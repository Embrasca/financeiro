-- ============================================================
-- 0020 — Acesso externo por contrato (executores / convidados)
--
-- * usuarios.externo: pessoa de fora (convidada da Microsoft). Não tem perfil
--   financeiro; só enxerga os contratos para os quais recebeu acesso.
-- * contrato_acessos: quem pode ver qual contrato, até quando e com quais
--   permissões (ver valores / atualizar andamento / anexar documentos /
--   lançar custos). Revogável. Tudo auditado.
-- * contrato_itens: andamento da execução (pendente / em andamento / entregue),
--   separado do faturamento.
-- * contrato_pedidos_custo: custo informado pelo executor; só vira conta a
--   pagar depois que o financeiro aprova.
-- * RLS: externo só lê o que o acesso permite; nenhuma tabela financeira
--   (títulos, baixas, bancos...) aceita perfil externo.
-- ============================================================

ALTER TABLE public.usuarios ADD COLUMN externo boolean NOT NULL DEFAULT false;

-- Quem está logado é externo?
CREATE OR REPLACE FUNCTION public.e_externo()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce((SELECT u.externo FROM public.usuarios u WHERE u.id = public.usuario_atual()), false)
$$;

-- Externo não enxerga a lista de usuários nem os avatares da equipe.
DROP POLICY "usuarios: leitura por quem tem sessão" ON public.usuarios;
CREATE POLICY "usuarios: leitura por quem tem sessão" ON public.usuarios
  FOR SELECT TO app_runtime
  USING ((SELECT public.usuario_atual()) IS NOT NULL AND NOT (SELECT public.e_externo()));
DROP POLICY "perfis_usuario: leitura" ON public.perfis_usuario;
CREATE POLICY "perfis_usuario: leitura" ON public.perfis_usuario FOR SELECT TO app_runtime
  USING ((SELECT public.usuario_atual()) IS NOT NULL AND NOT (SELECT public.e_externo()));

-- Pessoa externa nunca recebe perfil interno nem vira administrador.
CREATE OR REPLACE FUNCTION public.usuarios_externo_sem_perfil()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.externo AND (cardinality(NEW.perfis) > 0 OR NEW.administrador) THEN
    RAISE EXCEPTION 'Pessoa com acesso externo não pode ter perfil interno nem ser administradora.'
      USING ERRCODE = 'EMB13';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.externo IS DISTINCT FROM NEW.externo THEN
    RAISE EXCEPTION 'Não é possível trocar entre usuário interno e externo.' USING ERRCODE = 'EMB13';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER usuarios_1_externo BEFORE INSERT OR UPDATE ON public.usuarios
  FOR EACH ROW EXECUTE FUNCTION public.usuarios_externo_sem_perfil();

-- ------------------------------------------------------------
-- Acessos por contrato
-- ------------------------------------------------------------
CREATE TABLE public.contrato_acessos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contrato_id uuid NOT NULL REFERENCES public.contratos(id),
  usuario_id uuid NOT NULL REFERENCES public.usuarios(id),
  valido_ate date NOT NULL,
  ver_valores boolean NOT NULL DEFAULT false,
  atualizar_andamento boolean NOT NULL DEFAULT false,
  anexar_documentos boolean NOT NULL DEFAULT false,
  lancar_custos boolean NOT NULL DEFAULT false,
  revogado_em timestamptz,
  revogado_por uuid REFERENCES public.usuarios(id),
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id),
  CONSTRAINT contrato_acessos_uk UNIQUE (contrato_id, usuario_id)
);
CREATE INDEX contrato_acessos_usuario_idx ON public.contrato_acessos (usuario_id);

-- Acesso válido de uma pessoa a um contrato (e, se pedido, com a permissão).
-- Não é FORCE RLS: as funções SECURITY DEFINER abaixo precisam lê-la.
CREATE OR REPLACE FUNCTION public.acesso_externo_flag(p_contrato uuid, p_flag text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.contrato_acessos a
    JOIN public.usuarios u ON u.id = a.usuario_id AND u.ativo AND u.externo
    WHERE a.contrato_id = p_contrato
      AND a.usuario_id = public.usuario_atual()
      AND a.revogado_em IS NULL
      AND a.valido_ate >= current_date
      AND CASE p_flag
            WHEN 'ver' THEN true
            WHEN 'valores' THEN a.ver_valores
            WHEN 'andamento' THEN a.atualizar_andamento
            WHEN 'documentos' THEN a.anexar_documentos
            WHEN 'custos' THEN a.lancar_custos
            ELSE false END)
$$;

CREATE OR REPLACE FUNCTION public.externo_tem_acesso_valido(p_usuario uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.contrato_acessos a
    WHERE a.usuario_id = p_usuario AND a.revogado_em IS NULL AND a.valido_ate >= current_date)
$$;

CREATE TRIGGER contrato_acessos_carimbar BEFORE INSERT OR UPDATE ON public.contrato_acessos
  FOR EACH ROW EXECUTE FUNCTION public.carimbar();
CREATE TRIGGER contrato_acessos_sem_exclusao BEFORE DELETE ON public.contrato_acessos
  FOR EACH ROW EXECUTE FUNCTION public.proibir_exclusao();
CREATE TRIGGER contrato_acessos_sem_truncate BEFORE TRUNCATE ON public.contrato_acessos
  FOR EACH STATEMENT EXECUTE FUNCTION public.proibir_exclusao();
CREATE TRIGGER contrato_acessos_auditar AFTER INSERT OR UPDATE ON public.contrato_acessos
  FOR EACH ROW EXECUTE FUNCTION public.auditar();

ALTER TABLE public.contrato_acessos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.contrato_acessos FROM PUBLIC;
GRANT SELECT ON public.contrato_acessos TO app_backup;
GRANT SELECT ON public.contrato_acessos TO app_runtime;
CREATE POLICY "contrato_acessos: o próprio" ON public.contrato_acessos FOR SELECT TO app_runtime
  USING (usuario_id = (SELECT public.usuario_atual()));
-- Escrita só pelas funções abaixo (nada de INSERT/UPDATE direto).
CREATE POLICY "contrato_acessos: leitura" ON public.contrato_acessos FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro()));

-- Convida (ou renova) uma pessoa de fora para um contrato.
CREATE OR REPLACE FUNCTION public.acesso_externo_convidar(
  p_contrato uuid, p_nome text, p_email text, p_valido_ate date,
  p_ver_valores boolean, p_andamento boolean, p_documentos boolean, p_custos boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_email text := public.normalizar_email(p_email);
  v_usuario uuid; v_externo boolean; v_acesso uuid;
BEGIN
  IF NOT public.tem_perfil('financeiro') THEN
    RAISE EXCEPTION 'Somente o Financeiro pode conceder acesso externo.' USING ERRCODE = '42501';
  END IF;
  IF btrim(coalesce(p_nome, '')) = '' THEN
    RAISE EXCEPTION 'Informe o nome da pessoa.' USING ERRCODE = 'EMB13';
  END IF;
  IF p_valido_ate IS NULL OR p_valido_ate < current_date THEN
    RAISE EXCEPTION 'A validade do acesso precisa ser uma data de hoje em diante.' USING ERRCODE = 'EMB13';
  END IF;
  IF p_valido_ate > current_date + 730 THEN
    RAISE EXCEPTION 'A validade máxima do acesso é de 2 anos.' USING ERRCODE = 'EMB13';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.contratos WHERE id = p_contrato) THEN
    RAISE EXCEPTION 'Contrato não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  SELECT id, externo INTO v_usuario, v_externo FROM public.usuarios WHERE lower(email) = v_email;
  IF FOUND AND NOT v_externo THEN
    RAISE EXCEPTION 'Este e-mail já é de um usuário interno do sistema.' USING ERRCODE = 'EMB13';
  END IF;
  IF NOT FOUND THEN
    INSERT INTO public.usuarios (oid_entra, nome, email, perfis, administrador, externo)
    VALUES (NULL, left(btrim(p_nome), 200), v_email, '{}', false, true)
    RETURNING id INTO v_usuario;
  ELSE
    UPDATE public.usuarios SET ativo = true, nome = left(btrim(p_nome), 200) WHERE id = v_usuario;
  END IF;

  INSERT INTO public.contrato_acessos AS a
    (contrato_id, usuario_id, valido_ate, ver_valores, atualizar_andamento, anexar_documentos, lancar_custos)
  VALUES (p_contrato, v_usuario, p_valido_ate, coalesce(p_ver_valores, false),
          coalesce(p_andamento, false), coalesce(p_documentos, false), coalesce(p_custos, false))
  ON CONFLICT (contrato_id, usuario_id) DO UPDATE
    SET valido_ate = EXCLUDED.valido_ate, ver_valores = EXCLUDED.ver_valores,
        atualizar_andamento = EXCLUDED.atualizar_andamento,
        anexar_documentos = EXCLUDED.anexar_documentos, lancar_custos = EXCLUDED.lancar_custos,
        revogado_em = NULL, revogado_por = NULL
  RETURNING a.id INTO v_acesso;
  RETURN v_acesso;
END $$;

-- Muda validade/permissões de um acesso existente (não revogado).
CREATE OR REPLACE FUNCTION public.acesso_externo_alterar(
  p_id uuid, p_valido_ate date,
  p_ver_valores boolean, p_andamento boolean, p_documentos boolean, p_custos boolean
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.tem_perfil('financeiro') THEN
    RAISE EXCEPTION 'Somente o Financeiro pode alterar acessos externos.' USING ERRCODE = '42501';
  END IF;
  IF p_valido_ate IS NULL OR p_valido_ate > current_date + 730 THEN
    RAISE EXCEPTION 'A validade máxima do acesso é de 2 anos.' USING ERRCODE = 'EMB13';
  END IF;
  UPDATE public.contrato_acessos
     SET valido_ate = p_valido_ate, ver_valores = p_ver_valores, atualizar_andamento = p_andamento,
         anexar_documentos = p_documentos, lancar_custos = p_custos
   WHERE id = p_id AND revogado_em IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Acesso não encontrado ou já revogado.' USING ERRCODE = 'P0002';
  END IF;
END $$;

-- Revoga: some na hora; se a pessoa ficou sem nenhum contrato, derruba as sessões.
CREATE OR REPLACE FUNCTION public.acesso_externo_revogar(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_usuario uuid;
BEGIN
  IF NOT public.tem_perfil('financeiro') THEN
    RAISE EXCEPTION 'Somente o Financeiro pode revogar acessos externos.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.contrato_acessos SET revogado_em = now(), revogado_por = public.usuario_atual()
   WHERE id = p_id AND revogado_em IS NULL
   RETURNING usuario_id INTO v_usuario;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Acesso não encontrado ou já revogado.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.externo_tem_acesso_valido(v_usuario) THEN
    PERFORM public.encerrar_sessoes_usuario(v_usuario, 'acesso_revogado');
  END IF;
END $$;

-- ------------------------------------------------------------
-- Login e sessão do externo
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.usuario_entrar(p_oid text, p_email text)
RETURNS TABLE (usuario_id uuid, situacao text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  u public.usuarios%ROWTYPE;
  v_email text := lower(btrim(coalesce(p_email, '')));
BEGIN
  IF p_oid IS NULL OR btrim(p_oid) = '' OR p_oid = 'sistema' THEN
    RAISE EXCEPTION 'Identificador de usuário inválido.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO u FROM public.usuarios WHERE oid_entra = p_oid FOR UPDATE;
  IF NOT FOUND THEN
    IF v_email = '' THEN
      RETURN QUERY SELECT NULL::uuid, 'nao_cadastrado'::text; RETURN;
    END IF;
    SELECT * INTO u FROM public.usuarios WHERE lower(email) = v_email FOR UPDATE;
    IF NOT FOUND THEN
      RETURN QUERY SELECT NULL::uuid, 'nao_cadastrado'::text; RETURN;
    END IF;
    IF u.oid_entra IS NOT NULL THEN
      RETURN QUERY SELECT u.id, 'outra_conta'::text; RETURN;
    END IF;
    UPDATE public.usuarios SET oid_entra = p_oid, vinculado_em = now() WHERE id = u.id;
  END IF;

  IF NOT u.ativo THEN
    RETURN QUERY SELECT u.id, 'inativo'::text; RETURN;
  END IF;
  IF u.externo THEN
    IF NOT public.externo_tem_acesso_valido(u.id) THEN
      RETURN QUERY SELECT u.id, 'acesso_encerrado'::text; RETURN;
    END IF;
  ELSIF cardinality(u.perfis) = 0 AND NOT u.administrador THEN
    RETURN QUERY SELECT u.id, 'sem_perfil'::text; RETURN;
  END IF;

  UPDATE public.usuarios SET ultimo_login_em = now() WHERE id = u.id;
  RETURN QUERY SELECT u.id, 'ok'::text;
END $$;

CREATE OR REPLACE FUNCTION public.sessao_criar(
  p_usuario_id uuid, p_id_hash text, p_ip text, p_user_agent text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.usuarios u
    WHERE u.id = p_usuario_id AND u.ativo AND u.oid_entra IS NOT NULL
      AND NOT ('sistema' = ANY (u.perfis))
      AND ((NOT u.externo AND (cardinality(u.perfis) > 0 OR u.administrador))
           OR (u.externo AND public.externo_tem_acesso_valido(u.id)))
  ) THEN
    RAISE EXCEPTION 'Usuário sem acesso.' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.sessoes (id_hash, usuario_id, expira_absoluta_em, ip, user_agent)
  VALUES (p_id_hash, p_usuario_id, now() + interval '10 hours', p_ip, left(p_user_agent, 400));
END $$;

CREATE OR REPLACE FUNCTION public.sessao_validar(p_id_hash text)
RETURNS TABLE (usuario_id uuid, nome text, email text, perfis text[], expira_absoluta_em timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE s public.sessoes%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.sessoes WHERE id_hash = p_id_hash AND encerrada_em IS NULL;
  IF NOT FOUND THEN RETURN; END IF;

  IF s.expira_absoluta_em <= now() THEN
    UPDATE public.sessoes SET encerrada_em = now(), motivo_encerramento = 'tempo_maximo' WHERE id = s.id;
    RETURN;
  END IF;
  IF s.ultimo_uso_em <= now() - interval '30 minutes' THEN
    UPDATE public.sessoes SET encerrada_em = now(), motivo_encerramento = 'inatividade' WHERE id = s.id;
    RETURN;
  END IF;

  IF s.ultimo_uso_em < now() - interval '1 minute' THEN
    UPDATE public.sessoes SET ultimo_uso_em = now() WHERE id = s.id;
  END IF;

  RETURN QUERY
    SELECT u.id, u.nome, u.email,
           CASE WHEN u.externo THEN ARRAY['externo']
                ELSE u.perfis::text[] || CASE WHEN u.administrador THEN ARRAY['administrador'] ELSE '{}'::text[] END
           END,
           s.expira_absoluta_em
    FROM public.usuarios u
    WHERE u.id = s.usuario_id AND u.ativo
      AND ((NOT u.externo AND (cardinality(u.perfis) > 0 OR u.administrador))
           OR (u.externo AND public.externo_tem_acesso_valido(u.id)));
END $$;

-- ------------------------------------------------------------
-- Andamento dos itens (executor atualiza; não mexe em mais nada)
-- ------------------------------------------------------------
ALTER TABLE public.contrato_itens
  ADD COLUMN entrega_situacao text NOT NULL DEFAULT 'pendente'
    CHECK (entrega_situacao IN ('pendente', 'em_andamento', 'entregue')),
  ADD COLUMN entrega_data date,
  ADD COLUMN entrega_obs text CHECK (entrega_obs IS NULL OR length(entrega_obs) <= 500),
  ADD COLUMN entrega_atualizado_em timestamptz,
  ADD COLUMN entrega_atualizado_por uuid REFERENCES public.usuarios(id);

CREATE OR REPLACE FUNCTION public.contrato_itens_andamento()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_campos text[] := ARRAY['entrega_situacao','entrega_data','entrega_obs',
  'entrega_atualizado_em','entrega_atualizado_por','atualizado_em','atualizado_por'];
BEGIN
  IF public.e_externo() THEN
    IF (to_jsonb(NEW) - v_campos) IS DISTINCT FROM (to_jsonb(OLD) - v_campos) THEN
      RAISE EXCEPTION 'O acesso externo só pode atualizar o andamento do item.' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF NEW.entrega_situacao IS DISTINCT FROM OLD.entrega_situacao
     OR NEW.entrega_data IS DISTINCT FROM OLD.entrega_data
     OR NEW.entrega_obs IS DISTINCT FROM OLD.entrega_obs THEN
    NEW.entrega_atualizado_em := now();
    NEW.entrega_atualizado_por := public.usuario_atual();
    IF NEW.entrega_situacao = 'entregue' AND NEW.entrega_data IS NULL THEN
      NEW.entrega_data := current_date;
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contrato_itens_0_andamento BEFORE UPDATE ON public.contrato_itens
  FOR EACH ROW EXECUTE FUNCTION public.contrato_itens_andamento();

-- ------------------------------------------------------------
-- Pedidos de custo (informados pelo executor, aprovados pelo financeiro)
-- ------------------------------------------------------------
CREATE TABLE public.contrato_pedidos_custo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contrato_id uuid NOT NULL REFERENCES public.contratos(id),
  descricao text NOT NULL CHECK (length(trim(descricao)) BETWEEN 2 AND 200),
  valor numeric(14,2) NOT NULL CHECK (valor > 0),
  data_despesa date NOT NULL,
  situacao text NOT NULL DEFAULT 'pendente' CHECK (situacao IN ('pendente', 'aprovado', 'recusado')),
  decidido_em timestamptz,
  decidido_por uuid REFERENCES public.usuarios(id),
  motivo_decisao text CHECK (motivo_decisao IS NULL OR length(motivo_decisao) <= 300),
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id)
);
CREATE INDEX contrato_pedidos_custo_contrato_idx ON public.contrato_pedidos_custo (contrato_id);

-- Decisão só pelo financeiro; recusa exige motivo.
CREATE OR REPLACE FUNCTION public.pedido_custo_decisao()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.situacao := 'pendente'; NEW.decidido_em := NULL; NEW.decidido_por := NULL; NEW.motivo_decisao := NULL;
  ELSE
    IF OLD.situacao <> 'pendente' THEN
      RAISE EXCEPTION 'Este pedido de custo já foi decidido.' USING ERRCODE = 'EMB13';
    END IF;
    IF NEW.situacao <> 'pendente' THEN
      IF NEW.situacao = 'recusado' AND btrim(coalesce(NEW.motivo_decisao, '')) = '' THEN
        RAISE EXCEPTION 'Informe o motivo da recusa.' USING ERRCODE = 'EMB13';
      END IF;
      NEW.decidido_em := now(); NEW.decidido_por := public.usuario_atual();
    END IF;
    NEW.contrato_id := OLD.contrato_id; NEW.descricao := OLD.descricao;
    NEW.valor := OLD.valor; NEW.data_despesa := OLD.data_despesa;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contrato_pedidos_custo_1_decisao BEFORE INSERT OR UPDATE ON public.contrato_pedidos_custo
  FOR EACH ROW EXECUTE FUNCTION public.pedido_custo_decisao();
CREATE TRIGGER contrato_pedidos_custo_carimbar BEFORE INSERT OR UPDATE ON public.contrato_pedidos_custo
  FOR EACH ROW EXECUTE FUNCTION public.carimbar();
CREATE TRIGGER contrato_pedidos_custo_sem_exclusao BEFORE DELETE ON public.contrato_pedidos_custo
  FOR EACH ROW EXECUTE FUNCTION public.proibir_exclusao();
CREATE TRIGGER contrato_pedidos_custo_sem_truncate BEFORE TRUNCATE ON public.contrato_pedidos_custo
  FOR EACH STATEMENT EXECUTE FUNCTION public.proibir_exclusao();
CREATE TRIGGER contrato_pedidos_custo_auditar AFTER INSERT OR UPDATE ON public.contrato_pedidos_custo
  FOR EACH ROW EXECUTE FUNCTION public.auditar();

ALTER TABLE public.contrato_pedidos_custo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contrato_pedidos_custo FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.contrato_pedidos_custo FROM PUBLIC;
GRANT SELECT ON public.contrato_pedidos_custo TO app_backup;
GRANT SELECT, INSERT, UPDATE ON public.contrato_pedidos_custo TO app_runtime;
CREATE POLICY "pedidos_custo: leitura" ON public.contrato_pedidos_custo FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro())
         OR (criado_por = (SELECT public.usuario_atual())
             AND (SELECT public.acesso_externo_flag(contrato_id, 'ver'))));
CREATE POLICY "pedidos_custo: externo inclui" ON public.contrato_pedidos_custo FOR INSERT TO app_runtime
  WITH CHECK ((SELECT public.acesso_externo_flag(contrato_id, 'custos')));
CREATE POLICY "pedidos_custo: financeiro decide" ON public.contrato_pedidos_custo FOR UPDATE TO app_runtime
  USING ((SELECT public.tem_perfil('financeiro')))
  WITH CHECK ((SELECT public.tem_perfil('financeiro')));

-- ------------------------------------------------------------
-- Leitura (e andamento) do externo nas tabelas do contrato
-- ------------------------------------------------------------
CREATE POLICY "contratos: acesso externo" ON public.contratos FOR SELECT TO app_runtime
  USING ((SELECT public.acesso_externo_flag(id, 'ver')));
CREATE POLICY "contrato_itens: acesso externo" ON public.contrato_itens FOR SELECT TO app_runtime
  USING ((SELECT public.acesso_externo_flag(contrato_id, 'ver')));
CREATE POLICY "contrato_itens: externo atualiza andamento" ON public.contrato_itens FOR UPDATE TO app_runtime
  USING ((SELECT public.acesso_externo_flag(contrato_id, 'andamento')))
  WITH CHECK ((SELECT public.acesso_externo_flag(contrato_id, 'andamento')));
CREATE POLICY "contrato_aditivos: acesso externo" ON public.contrato_aditivos FOR SELECT TO app_runtime
  USING ((SELECT public.acesso_externo_flag(contrato_id, 'ver')));
CREATE POLICY "parceiros: acesso externo ao cliente do contrato" ON public.parceiros FOR SELECT TO app_runtime
  USING (EXISTS (SELECT 1 FROM public.contratos c WHERE c.parceiro_id = parceiros.id));

REVOKE ALL ON FUNCTION
  public.e_externo(), public.acesso_externo_flag(uuid, text), public.externo_tem_acesso_valido(uuid),
  public.acesso_externo_convidar(uuid, text, text, date, boolean, boolean, boolean, boolean),
  public.acesso_externo_alterar(uuid, date, boolean, boolean, boolean, boolean),
  public.acesso_externo_revogar(uuid)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  public.e_externo(), public.acesso_externo_flag(uuid, text),
  public.acesso_externo_convidar(uuid, text, text, date, boolean, boolean, boolean, boolean),
  public.acesso_externo_alterar(uuid, date, boolean, boolean, boolean, boolean),
  public.acesso_externo_revogar(uuid)
TO app_runtime;
