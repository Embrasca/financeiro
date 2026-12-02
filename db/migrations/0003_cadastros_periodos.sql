-- ============================================================
-- 0003 — Configurações, cadastros e períodos
-- Leitura: perfis de negócio + ti (somente leitura). Escrita conforme a
-- matriz de docs/PLANO.md §6. Nenhuma exclusão.
-- ============================================================

-- ------------------------------------------------------------
-- ALERTAS (estrutura usada por triggers desta e das próximas migrations)
-- ------------------------------------------------------------
CREATE TABLE public.alertas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo text NOT NULL,
  severidade text NOT NULL DEFAULT 'atencao' CHECK (severidade IN ('info', 'atencao', 'critico')),
  titulo text NOT NULL,
  mensagem text,
  entidade text,
  entidade_id uuid,
  perfis_destino public.perfil[] NOT NULL,
  enviado_teams_em timestamptz,
  enviado_email_em timestamptz,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id)
);
CREATE INDEX alertas_criado_em_idx ON public.alertas (criado_em DESC);

-- Registra um alerta (chamado por triggers e pelo servidor).
CREATE OR REPLACE FUNCTION public.alerta_registrar(
  p_tipo text, p_severidade text, p_titulo text, p_mensagem text,
  p_entidade text, p_entidade_id uuid, p_perfis public.perfil[]
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  INSERT INTO public.alertas (tipo, severidade, titulo, mensagem, entidade, entidade_id, perfis_destino)
  VALUES (p_tipo, p_severidade, p_titulo, p_mensagem, p_entidade, p_entidade_id, p_perfis)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- ------------------------------------------------------------
-- CONFIGURAÇÕES (chave → valor)
--   aprovacao.* e alerta.*  → editáveis pelo ti (com alerta aos aprovadores)
--   contabil.*              → editáveis pelo contador
-- ------------------------------------------------------------
CREATE TABLE public.configuracoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chave text NOT NULL UNIQUE CHECK (chave ~ '^(aprovacao|alerta|contabil)\.[a-z_]+$'),
  valor jsonb NOT NULL,
  descricao text NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id)
);

INSERT INTO public.configuracoes (chave, valor, descricao) VALUES
  ('aprovacao.limite_valor', '"10000.00"', 'Pagamentos acima deste valor (R$) exigem aprovação'),
  ('aprovacao.dias_parceiro_novo', '30', 'Parceiro cadastrado há menos de N dias exige aprovação'),
  ('aprovacao.dias_dados_bancarios', '30', 'Dados bancários/PIX alterados nos últimos N dias exigem aprovação'),
  ('alerta.horario_inicio', '"07:00"', 'Início do horário comercial (lançamentos fora geram alerta)'),
  ('alerta.horario_fim', '"20:00"', 'Fim do horário comercial'),
  ('alerta.falhas_login', '5', 'Falhas de login em 15 minutos que geram alerta'),
  ('contabil.conta_clientes', 'null', 'Conta contábil genérica de Clientes'),
  ('contabil.conta_fornecedores', 'null', 'Conta contábil genérica de Fornecedores'),
  ('contabil.conta_juros_multa_pagos', 'null', 'Despesa financeira: juros e multas pagos'),
  ('contabil.conta_juros_multa_recebidos', 'null', 'Receita financeira: juros e multas recebidos'),
  ('contabil.conta_descontos_obtidos', 'null', 'Receita financeira: descontos obtidos'),
  ('contabil.conta_descontos_concedidos', 'null', 'Despesa: descontos concedidos'),
  ('contabil.conta_tarifas_bancarias', 'null', 'Despesas bancárias (tarifas)'),
  ('contabil.conta_impostos_recolher', 'null', 'Impostos a recolher (guias provisionadas)');

CREATE OR REPLACE FUNCTION public.configuracoes_alertar_alteracao()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.chave LIKE 'aprovacao.%' AND NEW.valor IS DISTINCT FROM OLD.valor THEN
    PERFORM public.alerta_registrar(
      'limite_aprovacao_alterado', 'critico',
      'Regra de aprovação alterada',
      format('%s: %s → %s', NEW.descricao, OLD.valor, NEW.valor),
      'configuracoes', NEW.id, '{aprovador,ti}');
  END IF;
  RETURN NULL;
END $$;

-- ------------------------------------------------------------
-- PLANO DE CONTAS
-- ------------------------------------------------------------
CREATE TABLE public.contas_contabeis (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo_reduzido text NOT NULL UNIQUE CHECK (codigo_reduzido ~ '^[0-9A-Za-z.-]{1,20}$'),
  classificacao text NOT NULL UNIQUE CHECK (classificacao ~ '^[0-9]+(\.[0-9]+)*$'),
  descricao text NOT NULL CHECK (length(descricao) BETWEEN 2 AND 200),
  natureza public.natureza_conta NOT NULL,
  tipo public.tipo_conta_contabil NOT NULL,
  conta_pai_id uuid REFERENCES public.contas_contabeis(id),
  ativa boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id)
);

-- Conta utilizável em lançamentos e de-para: analítica e ativa.
CREATE OR REPLACE FUNCTION public.conta_utilizavel(p_conta uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.contas_contabeis WHERE id = p_conta AND tipo = 'analitica' AND ativa)
$$;

CREATE OR REPLACE FUNCTION public.exigir_conta_utilizavel()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_conta uuid;
BEGIN
  -- TG_ARGV[0] = nome da coluna; TG_ARGV[1] = 'opcional' permite NULL
  EXECUTE format('SELECT ($1).%I', TG_ARGV[0]) INTO v_conta USING NEW;
  IF v_conta IS NULL THEN
    IF coalesce(TG_ARGV[1], '') = 'opcional' THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'Conta contábil obrigatória em %.', TG_TABLE_NAME USING ERRCODE = 'EMB05';
  END IF;
  IF NOT public.conta_utilizavel(v_conta) THEN
    RAISE EXCEPTION 'A conta contábil precisa ser analítica e ativa.' USING ERRCODE = 'EMB04';
  END IF;
  RETURN NEW;
END $$;

-- ------------------------------------------------------------
-- CENTROS DE CUSTO
-- ------------------------------------------------------------
CREATE TABLE public.centros_custo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo text NOT NULL UNIQUE CHECK (codigo ~ '^[0-9A-Za-z.-]{1,20}$'),
  nome text NOT NULL CHECK (length(nome) BETWEEN 2 AND 120),
  responsavel text,
  ativo boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id)
);

-- ------------------------------------------------------------
-- CATEGORIAS (de-para obrigatório: conta_contabil_id NOT NULL)
-- ------------------------------------------------------------
CREATE TABLE public.categorias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL UNIQUE CHECK (length(nome) BETWEEN 2 AND 120),
  tipo public.tipo_categoria NOT NULL,
  conta_contabil_id uuid NOT NULL REFERENCES public.contas_contabeis(id),
  centro_custo_padrao_id uuid REFERENCES public.centros_custo(id),
  exige_documento_fiscal boolean NOT NULL DEFAULT true,
  ativa boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id)
);

-- ------------------------------------------------------------
-- TIPOS DE RETENÇÃO
-- ------------------------------------------------------------
CREATE TABLE public.tipos_retencao (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo text NOT NULL UNIQUE CHECK (codigo ~ '^[A-Z/]{2,12}$'),
  descricao text NOT NULL,
  conta_a_recolher_id uuid REFERENCES public.contas_contabeis(id),
  conta_a_recuperar_id uuid REFERENCES public.contas_contabeis(id),
  ativo boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id)
);
INSERT INTO public.tipos_retencao (codigo, descricao) VALUES
  ('IRRF', 'Imposto de Renda Retido na Fonte'),
  ('ISS', 'Imposto Sobre Serviços retido'),
  ('INSS', 'Contribuição previdenciária retida'),
  ('PIS', 'PIS retido'),
  ('COFINS', 'COFINS retida'),
  ('CSLL', 'CSLL retida');

-- ------------------------------------------------------------
-- PARCEIROS (clientes/fornecedores)
-- ------------------------------------------------------------
CREATE TABLE public.parceiros (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo_pessoa public.tipo_pessoa NOT NULL,
  cpf_cnpj text NOT NULL UNIQUE,
  razao_social text NOT NULL CHECK (length(razao_social) BETWEEN 2 AND 200),
  nome_fantasia text,
  papel public.papel_parceiro NOT NULL,
  email text,
  telefone text,
  banco text,
  agencia text,
  conta text,
  pix_tipo public.tipo_pix,
  pix_chave text,
  retencoes text[] NOT NULL DEFAULT '{}',
  conta_contabil_id uuid REFERENCES public.contas_contabeis(id),
  ativo boolean NOT NULL DEFAULT true,
  cadastrado_em timestamptz NOT NULL DEFAULT now(),
  dados_bancarios_alterados_em timestamptz,
  dados_bancarios_alterados_por uuid REFERENCES public.usuarios(id),
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id),
  CONSTRAINT parceiros_documento_valido CHECK (
    cpf_cnpj ~ '^[0-9A-Z]+$' AND public.documento_valido(cpf_cnpj)
    AND ((tipo_pessoa = 'fisica' AND length(cpf_cnpj) = 11)
      OR (tipo_pessoa = 'juridica' AND length(cpf_cnpj) = 14))
  ),
  CONSTRAINT parceiros_pix_completo CHECK ((pix_tipo IS NULL) = (pix_chave IS NULL))
);

CREATE TABLE public.parceiros_historico_bancario (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parceiro_id uuid NOT NULL REFERENCES public.parceiros(id),
  antes jsonb NOT NULL,
  depois jsonb NOT NULL,
  alterado_por uuid REFERENCES public.usuarios(id),
  alterado_em timestamptz NOT NULL DEFAULT now(),
  confirmado_por uuid REFERENCES public.usuarios(id),
  confirmado_em timestamptz,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id),
  CONSTRAINT historico_confirmacao_por_outra_pessoa CHECK (confirmado_por IS NULL OR confirmado_por <> alterado_por)
);
CREATE INDEX parceiros_historico_idx ON public.parceiros_historico_bancario (parceiro_id, alterado_em DESC);

-- Detecta alteração de dados bancários/PIX: marca o parceiro e grava histórico + alerta.
CREATE OR REPLACE FUNCTION public.parceiros_dados_bancarios()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.cadastrado_em := now();
    NEW.dados_bancarios_alterados_em := NULL;
    NEW.dados_bancarios_alterados_por := NULL;
    RETURN NEW;
  END IF;
  NEW.cadastrado_em := OLD.cadastrado_em;
  IF (NEW.banco, NEW.agencia, NEW.conta, NEW.pix_tipo, NEW.pix_chave)
     IS DISTINCT FROM (OLD.banco, OLD.agencia, OLD.conta, OLD.pix_tipo, OLD.pix_chave) THEN
    NEW.dados_bancarios_alterados_em := now();
    NEW.dados_bancarios_alterados_por := public.usuario_atual();
  ELSE
    NEW.dados_bancarios_alterados_em := OLD.dados_bancarios_alterados_em;
    NEW.dados_bancarios_alterados_por := OLD.dados_bancarios_alterados_por;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.parceiros_registrar_historico()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.dados_bancarios_alterados_em IS DISTINCT FROM OLD.dados_bancarios_alterados_em THEN
    INSERT INTO public.parceiros_historico_bancario (parceiro_id, antes, depois, alterado_por)
    VALUES (
      NEW.id,
      jsonb_build_object('banco', OLD.banco, 'agencia', OLD.agencia, 'conta', OLD.conta,
                         'pix_tipo', OLD.pix_tipo, 'pix_chave', OLD.pix_chave),
      jsonb_build_object('banco', NEW.banco, 'agencia', NEW.agencia, 'conta', NEW.conta,
                         'pix_tipo', NEW.pix_tipo, 'pix_chave', NEW.pix_chave),
      NEW.dados_bancarios_alterados_por);
    PERFORM public.alerta_registrar(
      'dados_bancarios_alterados', 'critico',
      'Dados bancários/PIX alterados',
      format('Parceiro %s teve dados bancários ou PIX alterados. Pagamentos exigirão aprovação.', NEW.razao_social),
      'parceiros', NEW.id, '{aprovador,financeiro,ti}');
  END IF;
  RETURN NULL;
END $$;

-- ------------------------------------------------------------
-- CONTAS BANCÁRIAS
-- ------------------------------------------------------------
CREATE TABLE public.contas_bancarias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL UNIQUE CHECK (length(nome) BETWEEN 2 AND 80),
  banco text NOT NULL,
  agencia text,
  conta text,
  tipo public.tipo_conta_bancaria NOT NULL,
  conta_contabil_id uuid NOT NULL REFERENCES public.contas_contabeis(id),
  saldo_inicial numeric(14,2) NOT NULL DEFAULT 0,
  data_corte date NOT NULL,
  ativa boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id)
);

-- ------------------------------------------------------------
-- PERÍODOS (competências)
-- ------------------------------------------------------------
CREATE TABLE public.periodos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competencia date NOT NULL UNIQUE CHECK (extract(day FROM competencia) = 1),
  situacao public.situacao_periodo NOT NULL DEFAULT 'aberto',
  fechamento_iniciado_por uuid REFERENCES public.usuarios(id),
  fechamento_iniciado_em timestamptz,
  fechado_por uuid REFERENCES public.usuarios(id),
  fechado_em timestamptz,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id)
);

CREATE TABLE public.periodos_reaberturas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  periodo_id uuid NOT NULL REFERENCES public.periodos(id),
  justificativa text NOT NULL CHECK (length(trim(justificativa)) >= 20),
  reaberto_por uuid NOT NULL REFERENCES public.usuarios(id),
  reaberto_em timestamptz NOT NULL DEFAULT now(),
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id)
);

-- Competência aberta? (sem registro = aberta; em_fechamento ainda aceita ajustes)
CREATE OR REPLACE FUNCTION public.periodo_aberto(p_data date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(
    (SELECT situacao <> 'fechado' FROM public.periodos
     WHERE competencia = date_trunc('month', p_data)::date),
    true)
$$;

-- Trigger genérico para tabelas com competência/data (usado na fase 2).
-- TG_ARGV[0] = coluna de data que define a competência.
CREATE OR REPLACE FUNCTION public.exigir_periodo_aberto()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_nova date; v_antiga date;
BEGIN
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    EXECUTE format('SELECT ($1).%I', TG_ARGV[0]) INTO v_nova USING NEW;
    IF v_nova IS NOT NULL AND NOT public.periodo_aberto(v_nova) THEN
      RAISE EXCEPTION 'Competência %/% está fechada: inclusão e alteração recusadas.',
        to_char(v_nova, 'MM'), to_char(v_nova, 'YYYY') USING ERRCODE = 'EMB02';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    EXECUTE format('SELECT ($1).%I', TG_ARGV[0]) INTO v_antiga USING OLD;
    IF v_antiga IS NOT NULL AND NOT public.periodo_aberto(v_antiga) THEN
      RAISE EXCEPTION 'Competência %/% está fechada: alteração recusada.',
        to_char(v_antiga, 'MM'), to_char(v_antiga, 'YYYY') USING ERRCODE = 'EMB02';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- Máquina de estados do período (garantida pelo banco):
--   aberto → em_fechamento        financeiro | contador
--   em_fechamento → aberto        financeiro | contador | aprovador (desiste do fechamento)
--   em_fechamento → fechado       aprovador
--   fechado → aberto              aprovador | contador, com reabertura justificada na MESMA transação
CREATE OR REPLACE FUNCTION public.periodos_transicao()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_usuario uuid := public.usuario_atual();
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.situacao <> 'aberto' THEN
      RAISE EXCEPTION 'Um período só pode ser criado como aberto.' USING ERRCODE = 'EMB07';
    END IF;
    RETURN NEW;
  END IF;

  NEW.competencia := OLD.competencia;
  IF NEW.situacao = OLD.situacao THEN
    NEW.fechado_por := OLD.fechado_por; NEW.fechado_em := OLD.fechado_em;
    NEW.fechamento_iniciado_por := OLD.fechamento_iniciado_por;
    NEW.fechamento_iniciado_em := OLD.fechamento_iniciado_em;
    RETURN NEW;
  END IF;

  IF OLD.situacao = 'aberto' AND NEW.situacao = 'em_fechamento' THEN
    IF NOT public.tem_algum_perfil(ARRAY['financeiro','contador']) THEN
      RAISE EXCEPTION 'Somente financeiro ou contador iniciam o fechamento.' USING ERRCODE = 'EMB12';
    END IF;
    NEW.fechamento_iniciado_por := v_usuario; NEW.fechamento_iniciado_em := now();
  ELSIF OLD.situacao = 'em_fechamento' AND NEW.situacao = 'aberto' THEN
    IF NOT public.tem_algum_perfil(ARRAY['financeiro','contador','aprovador']) THEN
      RAISE EXCEPTION 'Perfil sem permissão para cancelar o fechamento.' USING ERRCODE = 'EMB12';
    END IF;
    NEW.fechamento_iniciado_por := NULL; NEW.fechamento_iniciado_em := NULL;
  ELSIF OLD.situacao = 'em_fechamento' AND NEW.situacao = 'fechado' THEN
    IF NOT public.tem_perfil('aprovador') THEN
      RAISE EXCEPTION 'Somente o aprovador aprova o fechamento do mês.' USING ERRCODE = 'EMB12';
    END IF;
    IF OLD.fechamento_iniciado_por = v_usuario THEN
      RAISE EXCEPTION 'Quem iniciou o fechamento não pode aprová-lo.' USING ERRCODE = 'EMB06';
    END IF;
    NEW.fechado_por := v_usuario; NEW.fechado_em := now();
  ELSIF OLD.situacao = 'fechado' AND NEW.situacao = 'aberto' THEN
    IF NOT public.tem_algum_perfil(ARRAY['aprovador','contador']) THEN
      RAISE EXCEPTION 'Somente aprovador ou contador reabrem um período.' USING ERRCODE = 'EMB12';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.periodos_reaberturas r
      WHERE r.periodo_id = OLD.id AND r.reaberto_em = now() AND r.reaberto_por = v_usuario
    ) THEN
      RAISE EXCEPTION 'Reabertura exige justificativa registrada na mesma operação.' USING ERRCODE = 'EMB07';
    END IF;
    NEW.fechado_por := NULL; NEW.fechado_em := NULL;
    NEW.fechamento_iniciado_por := NULL; NEW.fechamento_iniciado_em := NULL;
  ELSE
    RAISE EXCEPTION 'Transição de período inválida: % → %.', OLD.situacao, NEW.situacao
      USING ERRCODE = 'EMB07';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.periodos_reabertura_alertar()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_comp date;
BEGIN
  SELECT competencia INTO v_comp FROM public.periodos WHERE id = NEW.periodo_id;
  PERFORM public.alerta_registrar(
    'periodo_reaberto', 'critico',
    format('Competência %s reaberta', to_char(v_comp, 'MM/YYYY')),
    NEW.justificativa, 'periodos', NEW.periodo_id, '{aprovador,contador,financeiro,ti}');
  RETURN NULL;
END $$;

-- Reabertura: autor e momento definidos pelo banco; só para período fechado.
CREATE OR REPLACE FUNCTION public.periodos_reabertura_preparar()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.reaberto_por := public.usuario_atual();
  NEW.reaberto_em := now();
  IF NOT EXISTS (SELECT 1 FROM public.periodos WHERE id = NEW.periodo_id AND situacao = 'fechado') THEN
    RAISE EXCEPTION 'Só é possível reabrir um período fechado.' USING ERRCODE = 'EMB07';
  END IF;
  RETURN NEW;
END $$;

-- Confirmação de alteração bancária: só os campos de confirmação mudam.
CREATE OR REPLACE FUNCTION public.historico_bancario_confirmar()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.parceiro_id := OLD.parceiro_id; NEW.antes := OLD.antes; NEW.depois := OLD.depois;
  NEW.alterado_por := OLD.alterado_por; NEW.alterado_em := OLD.alterado_em;
  NEW.confirmado_por := public.usuario_atual();
  NEW.confirmado_em := now();
  IF NEW.confirmado_por IS NOT DISTINCT FROM OLD.alterado_por THEN
    RAISE EXCEPTION 'Quem alterou os dados bancários não pode confirmá-los.' USING ERRCODE = 'EMB06';
  END IF;
  RETURN NEW;
END $$;

-- ------------------------------------------------------------
-- TRIGGERS (carimbo, auditoria, sem exclusão, regras)
-- ------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['alertas','configuracoes','contas_contabeis','centros_custo','categorias',
    'tipos_retencao','parceiros','parceiros_historico_bancario','contas_bancarias','periodos',
    'periodos_reaberturas']
  LOOP
    EXECUTE format('CREATE TRIGGER %1$s_carimbar BEFORE INSERT OR UPDATE ON public.%1$I
                    FOR EACH ROW EXECUTE FUNCTION public.carimbar()', t);
    EXECUTE format('CREATE TRIGGER %1$s_sem_exclusao BEFORE DELETE ON public.%1$I
                    FOR EACH ROW EXECUTE FUNCTION public.proibir_exclusao()', t);
    EXECUTE format('CREATE TRIGGER %1$s_sem_truncate BEFORE TRUNCATE ON public.%1$I
                    FOR EACH STATEMENT EXECUTE FUNCTION public.proibir_exclusao()', t);
    IF t <> 'alertas' THEN
      EXECUTE format('CREATE TRIGGER %1$s_auditar AFTER INSERT OR UPDATE ON public.%1$I
                      FOR EACH ROW EXECUTE FUNCTION public.auditar()', t);
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', t);
    EXECUTE format('GRANT SELECT ON public.%I TO app_backup', t);
  END LOOP;
END $$;

CREATE TRIGGER configuracoes_alertar AFTER UPDATE ON public.configuracoes
  FOR EACH ROW EXECUTE FUNCTION public.configuracoes_alertar_alteracao();
CREATE TRIGGER categorias_conta_utilizavel BEFORE INSERT OR UPDATE ON public.categorias
  FOR EACH ROW EXECUTE FUNCTION public.exigir_conta_utilizavel('conta_contabil_id');
CREATE TRIGGER contas_bancarias_conta_utilizavel BEFORE INSERT OR UPDATE ON public.contas_bancarias
  FOR EACH ROW EXECUTE FUNCTION public.exigir_conta_utilizavel('conta_contabil_id');
CREATE TRIGGER parceiros_conta_utilizavel BEFORE INSERT OR UPDATE ON public.parceiros
  FOR EACH ROW EXECUTE FUNCTION public.exigir_conta_utilizavel('conta_contabil_id', 'opcional');
CREATE TRIGGER tipos_retencao_conta_recolher BEFORE INSERT OR UPDATE ON public.tipos_retencao
  FOR EACH ROW EXECUTE FUNCTION public.exigir_conta_utilizavel('conta_a_recolher_id', 'opcional');
CREATE TRIGGER tipos_retencao_conta_recuperar BEFORE INSERT OR UPDATE ON public.tipos_retencao
  FOR EACH ROW EXECUTE FUNCTION public.exigir_conta_utilizavel('conta_a_recuperar_id', 'opcional');
-- Nome com prefixo "0" para rodar antes do carimbo (ordem alfabética dos triggers).
CREATE TRIGGER parceiros_0_dados_bancarios BEFORE INSERT OR UPDATE ON public.parceiros
  FOR EACH ROW EXECUTE FUNCTION public.parceiros_dados_bancarios();
CREATE TRIGGER parceiros_historico AFTER UPDATE ON public.parceiros
  FOR EACH ROW EXECUTE FUNCTION public.parceiros_registrar_historico();
CREATE TRIGGER periodos_0_transicao BEFORE INSERT OR UPDATE ON public.periodos
  FOR EACH ROW EXECUTE FUNCTION public.periodos_transicao();
CREATE TRIGGER periodos_reaberturas_0_preparar BEFORE INSERT ON public.periodos_reaberturas
  FOR EACH ROW EXECUTE FUNCTION public.periodos_reabertura_preparar();
CREATE TRIGGER parceiros_historico_bancario_0_confirmar BEFORE UPDATE ON public.parceiros_historico_bancario
  FOR EACH ROW EXECUTE FUNCTION public.historico_bancario_confirmar();
CREATE TRIGGER periodos_reaberturas_alertar AFTER INSERT ON public.periodos_reaberturas
  FOR EACH ROW EXECUTE FUNCTION public.periodos_reabertura_alertar();

-- ------------------------------------------------------------
-- POLÍTICAS RLS
-- ------------------------------------------------------------
-- Leitura de dados de negócio: financeiro, aprovador, contador, ti (só leitura) e sistema.
CREATE POLICY "configuracoes: leitura" ON public.configuracoes FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro()));
CREATE POLICY "configuracoes: ti altera aprovação e alertas" ON public.configuracoes FOR UPDATE TO app_runtime
  USING ((SELECT public.tem_perfil('ti')) AND (chave LIKE 'aprovacao.%' OR chave LIKE 'alerta.%'))
  WITH CHECK ((SELECT public.tem_perfil('ti')) AND (chave LIKE 'aprovacao.%' OR chave LIKE 'alerta.%'));
CREATE POLICY "configuracoes: contador altera contas padrão" ON public.configuracoes FOR UPDATE TO app_runtime
  USING ((SELECT public.tem_perfil('contador')) AND chave LIKE 'contabil.%')
  WITH CHECK ((SELECT public.tem_perfil('contador')) AND chave LIKE 'contabil.%');

CREATE POLICY "contas_contabeis: leitura" ON public.contas_contabeis FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro()));
CREATE POLICY "contas_contabeis: contador inclui" ON public.contas_contabeis FOR INSERT TO app_runtime
  WITH CHECK ((SELECT public.tem_perfil('contador')));
CREATE POLICY "contas_contabeis: contador altera" ON public.contas_contabeis FOR UPDATE TO app_runtime
  USING ((SELECT public.tem_perfil('contador'))) WITH CHECK ((SELECT public.tem_perfil('contador')));

CREATE POLICY "centros_custo: leitura" ON public.centros_custo FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro()));
CREATE POLICY "centros_custo: financeiro e contador incluem" ON public.centros_custo FOR INSERT TO app_runtime
  WITH CHECK ((SELECT public.tem_algum_perfil(ARRAY['financeiro','contador'])));
CREATE POLICY "centros_custo: financeiro e contador alteram" ON public.centros_custo FOR UPDATE TO app_runtime
  USING ((SELECT public.tem_algum_perfil(ARRAY['financeiro','contador'])))
  WITH CHECK ((SELECT public.tem_algum_perfil(ARRAY['financeiro','contador'])));

CREATE POLICY "categorias: leitura" ON public.categorias FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro()));
CREATE POLICY "categorias: financeiro e contador incluem" ON public.categorias FOR INSERT TO app_runtime
  WITH CHECK ((SELECT public.tem_algum_perfil(ARRAY['financeiro','contador'])));
CREATE POLICY "categorias: financeiro e contador alteram" ON public.categorias FOR UPDATE TO app_runtime
  USING ((SELECT public.tem_algum_perfil(ARRAY['financeiro','contador'])))
  WITH CHECK ((SELECT public.tem_algum_perfil(ARRAY['financeiro','contador'])));

CREATE POLICY "tipos_retencao: leitura" ON public.tipos_retencao FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro()));
CREATE POLICY "tipos_retencao: contador altera contas" ON public.tipos_retencao FOR UPDATE TO app_runtime
  USING ((SELECT public.tem_perfil('contador'))) WITH CHECK ((SELECT public.tem_perfil('contador')));

CREATE POLICY "parceiros: leitura" ON public.parceiros FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro()));
CREATE POLICY "parceiros: financeiro inclui" ON public.parceiros FOR INSERT TO app_runtime
  WITH CHECK ((SELECT public.tem_perfil('financeiro')));
CREATE POLICY "parceiros: financeiro altera" ON public.parceiros FOR UPDATE TO app_runtime
  USING ((SELECT public.tem_perfil('financeiro'))) WITH CHECK ((SELECT public.tem_perfil('financeiro')));

CREATE POLICY "historico_bancario: leitura" ON public.parceiros_historico_bancario FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro()));
-- Confirmação da alteração bancária: aprovador, e nunca quem alterou (CHECK da tabela).
CREATE POLICY "historico_bancario: aprovador confirma" ON public.parceiros_historico_bancario FOR UPDATE TO app_runtime
  USING ((SELECT public.tem_perfil('aprovador')) AND confirmado_por IS NULL)
  WITH CHECK ((SELECT public.tem_perfil('aprovador')) AND confirmado_por = (SELECT public.usuario_atual()));

CREATE POLICY "contas_bancarias: leitura" ON public.contas_bancarias FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro()));
CREATE POLICY "contas_bancarias: financeiro inclui" ON public.contas_bancarias FOR INSERT TO app_runtime
  WITH CHECK ((SELECT public.tem_perfil('financeiro')));
CREATE POLICY "contas_bancarias: financeiro altera" ON public.contas_bancarias FOR UPDATE TO app_runtime
  USING ((SELECT public.tem_perfil('financeiro'))) WITH CHECK ((SELECT public.tem_perfil('financeiro')));

CREATE POLICY "periodos: leitura" ON public.periodos FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro()));
CREATE POLICY "periodos: financeiro e contador abrem competência" ON public.periodos FOR INSERT TO app_runtime
  WITH CHECK ((SELECT public.tem_algum_perfil(ARRAY['financeiro','contador'])));
-- A transição detalhada é validada pelo trigger periodos_transicao.
CREATE POLICY "periodos: perfis do fechamento alteram" ON public.periodos FOR UPDATE TO app_runtime
  USING ((SELECT public.tem_algum_perfil(ARRAY['financeiro','contador','aprovador'])))
  WITH CHECK ((SELECT public.tem_algum_perfil(ARRAY['financeiro','contador','aprovador'])));

CREATE POLICY "reaberturas: leitura" ON public.periodos_reaberturas FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro()));
CREATE POLICY "reaberturas: aprovador e contador registram" ON public.periodos_reaberturas FOR INSERT TO app_runtime
  WITH CHECK ((SELECT public.tem_algum_perfil(ARRAY['aprovador','contador']))
              AND reaberto_por = (SELECT public.usuario_atual()));

CREATE POLICY "alertas: leitura pelos perfis de destino" ON public.alertas FOR SELECT TO app_runtime
  USING ((SELECT public.perfis_atuais()) && perfis_destino::text[] OR (SELECT public.tem_perfil('ti')));

-- ------------------------------------------------------------
-- PERMISSÕES DO RUNTIME (sem DELETE em nada)
-- ------------------------------------------------------------
GRANT SELECT, UPDATE ON public.configuracoes TO app_runtime;
GRANT SELECT, INSERT, UPDATE ON public.contas_contabeis, public.centros_custo, public.categorias,
  public.parceiros, public.contas_bancarias, public.periodos TO app_runtime;
GRANT SELECT, UPDATE ON public.tipos_retencao, public.parceiros_historico_bancario TO app_runtime;
GRANT SELECT, INSERT ON public.periodos_reaberturas TO app_runtime;
GRANT SELECT ON public.alertas TO app_runtime;

REVOKE ALL ON FUNCTION public.alerta_registrar(text, text, text, text, text, uuid, public.perfil[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.alerta_registrar(text, text, text, text, text, uuid, public.perfil[]) TO app_runtime;
