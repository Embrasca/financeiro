-- ============================================================
-- 0004 — Documentos (SharePoint), rotinas e alertas
-- ============================================================

-- ------------------------------------------------------------
-- PASTAS DO SHAREPOINT (cache: caminho → item id)
-- ------------------------------------------------------------
CREATE TABLE public.pastas_sharepoint (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  caminho text NOT NULL UNIQUE CHECK (caminho !~ '(^/|/$|\.\.)'),
  ano int CHECK (ano BETWEEN 2020 AND 2100),
  mes int CHECK (mes BETWEEN 1 AND 12),
  tipo text,
  graph_item_id text NOT NULL,
  somente_leitura boolean NOT NULL DEFAULT false,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id)
);

-- ------------------------------------------------------------
-- ANEXOS — referência ao arquivo no SharePoint (nunca o arquivo).
-- graph_item_id NUNCA é enviado ao navegador (ver src/lib/anexos.functions.ts).
-- ------------------------------------------------------------
CREATE TABLE public.anexos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entidade text NOT NULL CHECK (entidade IN (
    'titulo', 'baixa', 'transferencia', 'extrato', 'lancamento', 'parceiro',
    'fechamento', 'exportacao', 'caixa_entrada', 'teste_integracao')),
  entidade_id uuid,
  tipo_documento text NOT NULL CHECK (tipo_documento ~ '^[A-Z0-9_]{2,20}$'),
  competencia date CHECK (competencia IS NULL OR extract(day FROM competencia) = 1),
  pasta_id uuid NOT NULL REFERENCES public.pastas_sharepoint(id),
  graph_item_id text NOT NULL UNIQUE,
  nome_original text NOT NULL CHECK (length(nome_original) BETWEEN 1 AND 255),
  nome_armazenado text NOT NULL CHECK (length(nome_armazenado) BETWEEN 1 AND 255),
  tamanho bigint NOT NULL CHECK (tamanho > 0 AND tamanho <= 20 * 1024 * 1024),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  mime text NOT NULL CHECK (mime IN (
    'application/pdf', 'application/xml', 'image/jpeg', 'image/png',
    'application/x-ofx', 'text/csv')),
  metadados_sincronizados boolean NOT NULL DEFAULT false,
  ativo boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id)
);
CREATE INDEX anexos_entidade_idx ON public.anexos (entidade, entidade_id) WHERE ativo;
CREATE INDEX anexos_sha256_idx ON public.anexos (sha256);

-- Em anexos só podem mudar: ativo (substituição) e o indicador de metadados.
CREATE OR REPLACE FUNCTION public.anexos_imutaveis()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.entidade, NEW.entidade_id, NEW.tipo_documento, NEW.competencia, NEW.pasta_id,
      NEW.graph_item_id, NEW.nome_original, NEW.nome_armazenado, NEW.tamanho, NEW.sha256, NEW.mime)
     IS DISTINCT FROM
     (OLD.entidade, OLD.entidade_id, OLD.tipo_documento, OLD.competencia, OLD.pasta_id,
      OLD.graph_item_id, OLD.nome_original, OLD.nome_armazenado, OLD.tamanho, OLD.sha256, OLD.mime) THEN
    RAISE EXCEPTION 'Dados de um anexo não podem ser alterados; envie um novo arquivo.' USING ERRCODE = 'EMB01';
  END IF;
  RETURN NEW;
END $$;

-- ------------------------------------------------------------
-- EXECUÇÕES DAS ROTINAS (Cron, backup, restauração) — painel de saúde
-- ------------------------------------------------------------
CREATE TABLE public.execucoes_rotina (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rotina text NOT NULL CHECK (rotina IN (
    'caixa_entrada', 'alertas', 'resumo_semanal', 'backup', 'restauracao', 'teste_integracao')),
  inicio timestamptz NOT NULL DEFAULT now(),
  fim timestamptz,
  status text NOT NULL DEFAULT 'em_andamento' CHECK (status IN ('em_andamento', 'sucesso', 'falha')),
  mensagem text,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id)
);
CREATE INDEX execucoes_rotina_idx ON public.execucoes_rotina (rotina, inicio DESC);

-- ------------------------------------------------------------
-- REGRAS DE ALERTA e "visto por"
-- ------------------------------------------------------------
CREATE TABLE public.regras_alerta (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo text NOT NULL UNIQUE,
  descricao text NOT NULL,
  ativa boolean NOT NULL DEFAULT true,
  canais text[] NOT NULL DEFAULT '{sino}' CHECK (canais <@ ARRAY['sino','teams','email']),
  parametros jsonb NOT NULL DEFAULT '{}',
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id)
);
INSERT INTO public.regras_alerta (tipo, descricao, canais) VALUES
  ('dados_bancarios_alterados', 'Alteração de dados bancários ou PIX de parceiro', '{sino,teams,email}'),
  ('pagamento_acima_limite', 'Pagamento acima do limite de aprovação', '{sino,teams}'),
  ('pagamento_parceiro_novo', 'Pagamento a parceiro recém-cadastrado', '{sino,teams}'),
  ('titulo_duplicado', 'Título duplicado (mesmo parceiro, valor e documento)', '{sino,teams}'),
  ('lancamento_fora_horario', 'Lançamento fora do horário comercial', '{sino}'),
  ('estorno', 'Estorno de lançamento', '{sino,teams}'),
  ('periodo_reaberto', 'Reabertura de período', '{sino,teams,email}'),
  ('diferenca_conciliacao', 'Diferença de conciliação no fechamento', '{sino,teams}'),
  ('falhas_login', 'Várias falhas de login', '{sino,teams,email}'),
  ('limite_aprovacao_alterado', 'Alteração das regras de aprovação', '{sino,teams,email}'),
  ('rotina_falhou', 'Falha em rotina agendada, backup ou restauração', '{sino,teams,email}');

CREATE TABLE public.alertas_vistos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  alerta_id uuid NOT NULL REFERENCES public.alertas(id),
  usuario_id uuid NOT NULL REFERENCES public.usuarios(id),
  visto_em timestamptz NOT NULL DEFAULT now(),
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id),
  UNIQUE (alerta_id, usuario_id)
);

-- ------------------------------------------------------------
-- TRIGGERS
-- ------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pastas_sharepoint','anexos','execucoes_rotina','regras_alerta','alertas_vistos']
  LOOP
    EXECUTE format('CREATE TRIGGER %1$s_carimbar BEFORE INSERT OR UPDATE ON public.%1$I
                    FOR EACH ROW EXECUTE FUNCTION public.carimbar()', t);
    EXECUTE format('CREATE TRIGGER %1$s_sem_exclusao BEFORE DELETE ON public.%1$I
                    FOR EACH ROW EXECUTE FUNCTION public.proibir_exclusao()', t);
    EXECUTE format('CREATE TRIGGER %1$s_sem_truncate BEFORE TRUNCATE ON public.%1$I
                    FOR EACH STATEMENT EXECUTE FUNCTION public.proibir_exclusao()', t);
    IF t IN ('anexos', 'regras_alerta', 'pastas_sharepoint') THEN
      EXECUTE format('CREATE TRIGGER %1$s_auditar AFTER INSERT OR UPDATE ON public.%1$I
                      FOR EACH ROW EXECUTE FUNCTION public.auditar()', t);
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', t);
    EXECUTE format('GRANT SELECT ON public.%I TO app_backup', t);
  END LOOP;
END $$;

CREATE TRIGGER anexos_0_imutaveis BEFORE UPDATE ON public.anexos
  FOR EACH ROW EXECUTE FUNCTION public.anexos_imutaveis();

-- Falha de rotina gera alerta.
CREATE OR REPLACE FUNCTION public.execucoes_rotina_alertar_falha()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'falha' AND OLD.status IS DISTINCT FROM 'falha' THEN
    PERFORM public.alerta_registrar('rotina_falhou', 'critico',
      format('Falha na rotina "%s"', NEW.rotina), left(NEW.mensagem, 500),
      'execucoes_rotina', NEW.id, '{ti}');
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER execucoes_rotina_alertar AFTER UPDATE ON public.execucoes_rotina
  FOR EACH ROW EXECUTE FUNCTION public.execucoes_rotina_alertar_falha();

-- ------------------------------------------------------------
-- POLÍTICAS RLS
-- ------------------------------------------------------------
CREATE POLICY "pastas: leitura" ON public.pastas_sharepoint FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro()));
CREATE POLICY "pastas: criadas por quem envia documentos ou administra" ON public.pastas_sharepoint
  FOR INSERT TO app_runtime
  WITH CHECK ((SELECT public.tem_algum_perfil(ARRAY['financeiro','contador','aprovador','ti','sistema'])));
CREATE POLICY "pastas: atualizadas por quem administra ou fecha o mês" ON public.pastas_sharepoint
  FOR UPDATE TO app_runtime
  USING ((SELECT public.tem_algum_perfil(ARRAY['aprovador','ti','sistema'])))
  WITH CHECK ((SELECT public.tem_algum_perfil(ARRAY['aprovador','ti','sistema'])));

CREATE POLICY "anexos: leitura" ON public.anexos FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro()));
-- Envio: financeiro (documentos do dia a dia); contador/aprovador (fechamento e exportação);
-- ti somente o arquivo de teste da integração; sistema (caixa de entrada).
CREATE POLICY "anexos: inclusão por perfil e tipo" ON public.anexos FOR INSERT TO app_runtime
  WITH CHECK (
    (SELECT public.tem_perfil('financeiro')) AND entidade NOT IN ('teste_integracao', 'exportacao', 'fechamento')
    OR (SELECT public.tem_algum_perfil(ARRAY['contador','aprovador'])) AND entidade IN ('exportacao', 'fechamento', 'lancamento')
    OR (SELECT public.tem_perfil('ti')) AND entidade = 'teste_integracao'
    OR (SELECT public.tem_perfil('sistema')) AND entidade = 'caixa_entrada'
  );
CREATE POLICY "anexos: inativação/metadados por quem envia" ON public.anexos FOR UPDATE TO app_runtime
  USING ((SELECT public.tem_algum_perfil(ARRAY['financeiro','contador','aprovador','ti','sistema'])))
  WITH CHECK ((SELECT public.tem_algum_perfil(ARRAY['financeiro','contador','aprovador','ti','sistema'])));

CREATE POLICY "execucoes: leitura" ON public.execucoes_rotina FOR SELECT TO app_runtime
  USING ((SELECT public.tem_algum_perfil(ARRAY['ti','aprovador','contador','sistema'])));
CREATE POLICY "execucoes: sistema e ti registram" ON public.execucoes_rotina FOR INSERT TO app_runtime
  WITH CHECK ((SELECT public.tem_algum_perfil(ARRAY['ti','sistema'])));
CREATE POLICY "execucoes: sistema e ti concluem" ON public.execucoes_rotina FOR UPDATE TO app_runtime
  USING ((SELECT public.tem_algum_perfil(ARRAY['ti','sistema'])))
  WITH CHECK ((SELECT public.tem_algum_perfil(ARRAY['ti','sistema'])));

CREATE POLICY "regras_alerta: leitura" ON public.regras_alerta FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro()));
CREATE POLICY "regras_alerta: ti altera" ON public.regras_alerta FOR UPDATE TO app_runtime
  USING ((SELECT public.tem_perfil('ti'))) WITH CHECK ((SELECT public.tem_perfil('ti')));

CREATE POLICY "alertas_vistos: o próprio usuário" ON public.alertas_vistos FOR SELECT TO app_runtime
  USING (usuario_id = (SELECT public.usuario_atual()));
CREATE POLICY "alertas_vistos: marca o próprio" ON public.alertas_vistos FOR INSERT TO app_runtime
  WITH CHECK (usuario_id = (SELECT public.usuario_atual()));

-- O sistema (rotinas) marca o envio por Teams/e-mail.
CREATE POLICY "alertas: sistema marca envio" ON public.alertas FOR UPDATE TO app_runtime
  USING ((SELECT public.tem_perfil('sistema'))) WITH CHECK ((SELECT public.tem_perfil('sistema')));
GRANT UPDATE (enviado_teams_em, enviado_email_em) ON public.alertas TO app_runtime;

-- ------------------------------------------------------------
-- PERMISSÕES DO RUNTIME (sem DELETE)
-- ------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE ON public.pastas_sharepoint, public.anexos, public.execucoes_rotina TO app_runtime;
GRANT SELECT, UPDATE ON public.regras_alerta TO app_runtime;
GRANT SELECT, INSERT ON public.alertas_vistos TO app_runtime;
