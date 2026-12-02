-- ============================================================
-- 0002 — Identidade, sessões, contexto RLS e auditoria
-- ============================================================

-- ------------------------------------------------------------
-- USUÁRIOS (sincronizados do Entra ID a cada login)
-- ------------------------------------------------------------
CREATE TABLE public.usuarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  oid_entra text NOT NULL UNIQUE,
  nome text NOT NULL,
  email text NOT NULL,
  perfis public.perfil[] NOT NULL DEFAULT '{}',
  ativo boolean NOT NULL DEFAULT true,
  ultimo_login_em timestamptz,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid
);

-- Usuário técnico das rotinas agendadas (Cron).
INSERT INTO public.usuarios (oid_entra, nome, email, perfis)
VALUES ('sistema', 'Sistema', 'sistema@financeiro.embrasca.com.br', '{sistema}');

-- ------------------------------------------------------------
-- SESSÕES — o cookie guarda o ID bruto; aqui só o HMAC-SHA256 dele.
-- Acesso exclusivo por funções SECURITY DEFINER (sem GRANT direto).
-- ------------------------------------------------------------
CREATE TABLE public.sessoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_hash text NOT NULL UNIQUE CHECK (id_hash ~ '^[0-9a-f]{64}$'),
  usuario_id uuid NOT NULL REFERENCES public.usuarios(id),
  ultimo_uso_em timestamptz NOT NULL DEFAULT now(),
  expira_absoluta_em timestamptz NOT NULL,
  encerrada_em timestamptz,
  motivo_encerramento text,
  ip text,
  user_agent text,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid
);
CREATE INDEX sessoes_usuario_idx ON public.sessoes (usuario_id) WHERE encerrada_em IS NULL;

-- ------------------------------------------------------------
-- CONTEXTO DA REQUISIÇÃO
-- A aplicação define, dentro da transação:
--   set_config('app.sessao', <hash da sessão>, true)
--   set_config('app.ip', ..., true) e set_config('app.user_agent', ..., true)
-- Usuário e perfis são DERIVADOS da sessão válida no banco — não basta
-- definir uma variável para se passar por outro usuário.
-- Inatividade: 30 min. Máximo absoluto: 10 h (expira_absoluta_em).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.usuario_atual()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT s.usuario_id
  FROM public.sessoes s
  JOIN public.usuarios u ON u.id = s.usuario_id
  WHERE s.id_hash = nullif(current_setting('app.sessao', true), '')
    AND s.encerrada_em IS NULL
    AND s.ultimo_uso_em > now() - interval '30 minutes'
    AND s.expira_absoluta_em > now()
    AND u.ativo
$$;

CREATE OR REPLACE FUNCTION public.perfis_atuais()
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(
    (SELECT u.perfis::text[] FROM public.usuarios u WHERE u.id = public.usuario_atual()),
    '{}'::text[])
$$;

CREATE OR REPLACE FUNCTION public.tem_perfil(p text)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT p = ANY (public.perfis_atuais())
$$;

CREATE OR REPLACE FUNCTION public.tem_algum_perfil(ps text[])
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT public.perfis_atuais() && ps
$$;

-- Perfis humanos com leitura dos dados financeiros (ti incluso — DECISOES D04).
CREATE OR REPLACE FUNCTION public.pode_ler_financeiro()
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT public.tem_algum_perfil(ARRAY['financeiro','aprovador','contador','ti','sistema'])
$$;

-- ------------------------------------------------------------
-- TRIGGER GENÉRICO: carimbo de criação/alteração
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.carimbar()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.criado_em := now();
    NEW.criado_por := public.usuario_atual();
  ELSE
    NEW.id := OLD.id;
    NEW.criado_em := OLD.criado_em;
    NEW.criado_por := OLD.criado_por;
  END IF;
  NEW.atualizado_em := now();
  NEW.atualizado_por := public.usuario_atual();
  RETURN NEW;
END $$;

CREATE TRIGGER usuarios_carimbar BEFORE INSERT OR UPDATE ON public.usuarios
  FOR EACH ROW EXECUTE FUNCTION public.carimbar();
CREATE TRIGGER sessoes_carimbar BEFORE INSERT OR UPDATE ON public.sessoes
  FOR EACH ROW EXECUTE FUNCTION public.carimbar();

-- ------------------------------------------------------------
-- AUDITORIA — somente inclusão
-- ------------------------------------------------------------
CREATE TABLE public.auditoria (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  acao text NOT NULL,
  entidade text NOT NULL,
  entidade_id uuid,
  antes jsonb,
  depois jsonb,
  detalhes jsonb,
  usuario_id uuid REFERENCES public.usuarios(id),
  ip text,
  user_agent text,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid
);
CREATE INDEX auditoria_criado_em_idx ON public.auditoria (criado_em DESC);
CREATE INDEX auditoria_entidade_idx ON public.auditoria (entidade, entidade_id);
CREATE INDEX auditoria_usuario_idx ON public.auditoria (usuario_id, criado_em DESC);

CREATE OR REPLACE FUNCTION public.auditoria_imutavel()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'A auditoria é somente inclusão: registros não podem ser alterados nem excluídos.'
    USING ERRCODE = 'EMB08';
END $$;

CREATE TRIGGER auditoria_sem_alteracao BEFORE UPDATE OR DELETE ON public.auditoria
  FOR EACH ROW EXECUTE FUNCTION public.auditoria_imutavel();
CREATE TRIGGER auditoria_sem_truncate BEFORE TRUNCATE ON public.auditoria
  FOR EACH STATEMENT EXECUTE FUNCTION public.auditoria_imutavel();

-- Trigger genérico: grava inclusão/alteração de qualquer tabela auditada.
CREATE OR REPLACE FUNCTION public.auditar()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO public.auditoria (acao, entidade, entidade_id, antes, depois, usuario_id, ip, user_agent)
  VALUES (
    CASE TG_OP WHEN 'INSERT' THEN 'inclusao' WHEN 'UPDATE' THEN 'alteracao' ELSE lower(TG_OP) END,
    TG_TABLE_NAME,
    CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END,
    CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
    CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END,
    public.usuario_atual(),
    nullif(current_setting('app.ip', true), ''),
    left(nullif(current_setting('app.user_agent', true), ''), 400)
  );
  RETURN NULL;
END $$;

CREATE TRIGGER usuarios_auditar AFTER INSERT OR UPDATE ON public.usuarios
  FOR EACH ROW EXECUTE FUNCTION public.auditar();

-- ------------------------------------------------------------
-- FUNÇÕES DE SESSÃO E LOGIN (únicas portas de entrada sem sessão)
-- ------------------------------------------------------------

-- Sincroniza o usuário do Entra ID. Retorna o id interno.
CREATE OR REPLACE FUNCTION public.usuario_sincronizar(
  p_oid text, p_nome text, p_email text, p_perfis public.perfil[]
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  IF p_oid IS NULL OR p_oid = '' OR p_oid = 'sistema' THEN
    RAISE EXCEPTION 'Identificador de usuário inválido.' USING ERRCODE = '22023';
  END IF;
  IF 'sistema' = ANY (p_perfis) THEN
    RAISE EXCEPTION 'Perfil técnico não pode ser atribuído a pessoas.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.usuarios (oid_entra, nome, email, perfis, ultimo_login_em)
  VALUES (p_oid, p_nome, lower(p_email), p_perfis, now())
  ON CONFLICT (oid_entra) DO UPDATE
    SET nome = EXCLUDED.nome, email = EXCLUDED.email, perfis = EXCLUDED.perfis,
        ultimo_login_em = now()
  RETURNING id INTO v_id;
  -- Se o usuário perdeu todos os grupos, encerra sessões abertas.
  IF cardinality(p_perfis) = 0 THEN
    UPDATE public.sessoes SET encerrada_em = now(), motivo_encerramento = 'sem_perfil'
    WHERE usuario_id = v_id AND encerrada_em IS NULL;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.sessao_criar(
  p_usuario_id uuid, p_id_hash text, p_ip text, p_user_agent text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.usuarios
    WHERE id = p_usuario_id AND ativo AND cardinality(perfis) > 0 AND NOT ('sistema' = ANY (perfis))
  ) THEN
    RAISE EXCEPTION 'Usuário sem acesso.' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.sessoes (id_hash, usuario_id, expira_absoluta_em, ip, user_agent)
  VALUES (p_id_hash, p_usuario_id, now() + interval '10 hours', p_ip, left(p_user_agent, 400));
END $$;

-- Valida a sessão e renova a inatividade. Sessão vencida é encerrada.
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

  -- Renova no máximo uma vez por minuto (menos escrita).
  IF s.ultimo_uso_em < now() - interval '1 minute' THEN
    UPDATE public.sessoes SET ultimo_uso_em = now() WHERE id = s.id;
  END IF;

  RETURN QUERY
    SELECT u.id, u.nome, u.email, u.perfis::text[], s.expira_absoluta_em
    FROM public.usuarios u
    WHERE u.id = s.usuario_id AND u.ativo AND cardinality(u.perfis) > 0;
END $$;

CREATE OR REPLACE FUNCTION public.sessao_encerrar(p_id_hash text, p_motivo text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_usuario uuid;
BEGIN
  UPDATE public.sessoes SET encerrada_em = now(), motivo_encerramento = left(p_motivo, 40)
  WHERE id_hash = p_id_hash AND encerrada_em IS NULL
  RETURNING usuario_id INTO v_usuario;
  RETURN v_usuario;
END $$;

-- Sessão técnica curta (5 min) para as rotinas agendadas. Devolve o hash
-- que a rotina usa em app.sessao. O perfil 'sistema' tem políticas estreitas.
CREATE OR REPLACE FUNCTION public.sessao_sistema_abrir()
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_hash text := encode(sha256(gen_random_uuid()::text::bytea || gen_random_uuid()::text::bytea), 'hex');
BEGIN
  INSERT INTO public.sessoes (id_hash, usuario_id, expira_absoluta_em, user_agent)
  SELECT v_hash, id, now() + interval '5 minutes', 'cron'
  FROM public.usuarios WHERE oid_entra = 'sistema';
  RETURN v_hash;
END $$;

-- Eventos de acesso (login, falha, logout) — podem ocorrer sem sessão.
CREATE OR REPLACE FUNCTION public.registrar_acesso(
  p_acao text, p_usuario_id uuid, p_detalhes jsonb, p_ip text, p_user_agent text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF p_acao NOT IN ('login', 'login_falha', 'logout', 'sessao_expirada', 'acesso_negado') THEN
    RAISE EXCEPTION 'Ação de acesso inválida.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.auditoria (acao, entidade, entidade_id, detalhes, usuario_id, ip, user_agent)
  VALUES (p_acao, 'acesso', p_usuario_id, p_detalhes, p_usuario_id, p_ip, left(p_user_agent, 400));
END $$;

-- ------------------------------------------------------------
-- RLS
-- ------------------------------------------------------------
ALTER TABLE public.usuarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usuarios FORCE ROW LEVEL SECURITY;
ALTER TABLE public.sessoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessoes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.auditoria ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auditoria FORCE ROW LEVEL SECURITY;

CREATE POLICY "usuarios: leitura por quem tem sessão" ON public.usuarios
  FOR SELECT TO app_runtime USING ((SELECT public.usuario_atual()) IS NOT NULL);
-- Sem políticas de escrita: usuários só mudam via usuario_sincronizar().
-- Sessões: nenhuma política para app_runtime (acesso só pelas funções).

CREATE POLICY "auditoria: leitura por aprovador, contador e ti" ON public.auditoria
  FOR SELECT TO app_runtime
  USING ((SELECT public.tem_algum_perfil(ARRAY['aprovador','contador','ti'])));
CREATE POLICY "auditoria: inclusão em nome do próprio usuário" ON public.auditoria
  FOR INSERT TO app_runtime
  WITH CHECK (usuario_id = (SELECT public.usuario_atual()));

-- ------------------------------------------------------------
-- PERMISSÕES
-- ------------------------------------------------------------
REVOKE ALL ON public.usuarios, public.sessoes, public.auditoria FROM PUBLIC;
GRANT SELECT ON public.usuarios TO app_runtime;
GRANT SELECT, INSERT ON public.auditoria TO app_runtime;   -- só inclusão e leitura
GRANT SELECT ON public.usuarios, public.sessoes, public.auditoria TO app_backup;

REVOKE ALL ON FUNCTION
  public.usuario_sincronizar(text, text, text, public.perfil[]),
  public.sessao_criar(uuid, text, text, text),
  public.sessao_validar(text),
  public.sessao_encerrar(text, text),
  public.sessao_sistema_abrir(),
  public.registrar_acesso(text, uuid, jsonb, text, text),
  public.auditar()
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  public.usuario_sincronizar(text, text, text, public.perfil[]),
  public.sessao_criar(uuid, text, text, text),
  public.sessao_validar(text),
  public.sessao_encerrar(text, text),
  public.sessao_sistema_abrir(),
  public.registrar_acesso(text, uuid, jsonb, text, text)
TO app_runtime;
