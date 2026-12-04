-- ============================================================
-- 0005 — Acesso cadastrado no sistema (DECISOES D36)
--
-- O Entra ID só prova QUEM é a pessoa (conta Microsoft 365 da Embrasca,
-- locatário único). QUEM PODE ENTRAR e COM QUAL PERFIL é decidido aqui:
--   1. o administrador cadastra a pessoa pelo e-mail, com os perfis;
--   2. no primeiro login, a conta Microsoft com esse e-mail é vinculada
--      (oid_entra) ao cadastro; daí em diante vale o oid, não o e-mail;
--   3. sem cadastro ativo, não há sessão — mesmo com conta Microsoft válida.
-- ============================================================

-- Pessoa cadastrada que ainda não entrou não tem oid.
ALTER TABLE public.usuarios ALTER COLUMN oid_entra DROP NOT NULL;
ALTER TABLE public.usuarios ADD COLUMN administrador boolean NOT NULL DEFAULT false;
ALTER TABLE public.usuarios ADD COLUMN vinculado_em timestamptz;
UPDATE public.usuarios SET vinculado_em = criado_em
  WHERE oid_entra IS NOT NULL AND oid_entra <> 'sistema';

-- Um cadastro por e-mail (o formato é validado em normalizar_email()).
CREATE UNIQUE INDEX usuarios_email_uk ON public.usuarios (lower(email));

-- O perfil vinha do token (Funções de aplicativo). Não vem mais.
DROP FUNCTION public.usuario_sincronizar(text, text, text, public.perfil[]);

-- ------------------------------------------------------------
-- Quem administra os acessos
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.e_administrador()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(
    (SELECT u.administrador FROM public.usuarios u WHERE u.id = public.usuario_atual()),
    false)
$$;

CREATE OR REPLACE FUNCTION public.exigir_administrador()
RETURNS void LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF NOT public.e_administrador() THEN
    RAISE EXCEPTION 'Somente o administrador de acessos pode cadastrar ou alterar usuários.'
      USING ERRCODE = 'EMB12';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.normalizar_email(p_email text)
RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE v text := lower(btrim(coalesce(p_email, '')));
BEGIN
  IF v !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' OR length(v) > 320 THEN
    RAISE EXCEPTION 'E-mail inválido.' USING ERRCODE = 'EMB13';
  END IF;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.validar_perfis_pessoa(p_perfis public.perfil[])
RETURNS void LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF 'sistema' = ANY (coalesce(p_perfis, '{}')) THEN
    RAISE EXCEPTION 'Perfil técnico não pode ser atribuído a pessoas.' USING ERRCODE = '22023';
  END IF;
END $$;

-- ------------------------------------------------------------
-- LOGIN: identifica a pessoa pela conta Microsoft já validada.
-- Situações: ok | nao_cadastrado | outra_conta | inativo | sem_perfil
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
    -- O e-mail já pertence a outra conta Microsoft (ou ao usuário técnico).
    IF u.oid_entra IS NOT NULL THEN
      RETURN QUERY SELECT u.id, 'outra_conta'::text; RETURN;
    END IF;
    UPDATE public.usuarios SET oid_entra = p_oid, vinculado_em = now() WHERE id = u.id;
  END IF;

  IF NOT u.ativo THEN
    RETURN QUERY SELECT u.id, 'inativo'::text; RETURN;
  END IF;
  IF cardinality(u.perfis) = 0 AND NOT u.administrador THEN
    RETURN QUERY SELECT u.id, 'sem_perfil'::text; RETURN;
  END IF;

  UPDATE public.usuarios SET ultimo_login_em = now() WHERE id = u.id;
  RETURN QUERY SELECT u.id, 'ok'::text;
END $$;

-- ------------------------------------------------------------
-- SESSÃO: o administrador (mesmo sem perfil financeiro) também entra.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sessao_criar(
  p_usuario_id uuid, p_id_hash text, p_ip text, p_user_agent text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.usuarios
    WHERE id = p_usuario_id AND ativo AND oid_entra IS NOT NULL
      AND (cardinality(perfis) > 0 OR administrador)
      AND NOT ('sistema' = ANY (perfis))
  ) THEN
    RAISE EXCEPTION 'Usuário sem acesso.' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.sessoes (id_hash, usuario_id, expira_absoluta_em, ip, user_agent)
  VALUES (p_id_hash, p_usuario_id, now() + interval '10 hours', p_ip, left(p_user_agent, 400));
END $$;

-- Devolve 'administrador' junto dos perfis (só para a aplicação; o RLS usa perfis_atuais()).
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
           u.perfis::text[] || CASE WHEN u.administrador THEN ARRAY['administrador'] ELSE '{}'::text[] END,
           s.expira_absoluta_em
    FROM public.usuarios u
    WHERE u.id = s.usuario_id AND u.ativo AND (cardinality(u.perfis) > 0 OR u.administrador);
END $$;

-- Encerra as sessões abertas de quem perdeu o acesso.
CREATE OR REPLACE FUNCTION public.encerrar_sessoes_usuario(p_usuario_id uuid, p_motivo text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE public.sessoes SET encerrada_em = now(), motivo_encerramento = left(p_motivo, 40)
  WHERE usuario_id = p_usuario_id AND encerrada_em IS NULL
$$;

-- ------------------------------------------------------------
-- CADASTRO PELO ADMINISTRADOR (tela Administração › Usuários e perfis)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.usuario_cadastrar(
  p_email text, p_nome text, p_perfis public.perfil[], p_administrador boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM public.exigir_administrador();
  PERFORM public.validar_perfis_pessoa(p_perfis);
  IF btrim(coalesce(p_nome, '')) = '' THEN
    RAISE EXCEPTION 'Informe o nome.' USING ERRCODE = 'EMB13';
  END IF;
  INSERT INTO public.usuarios (oid_entra, nome, email, perfis, administrador)
  VALUES (NULL, left(btrim(p_nome), 200), public.normalizar_email(p_email),
          coalesce(p_perfis, '{}'), coalesce(p_administrador, false))
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.usuario_alterar(
  p_id uuid, p_email text, p_nome text, p_perfis public.perfil[],
  p_administrador boolean, p_ativo boolean
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  u public.usuarios%ROWTYPE;
  v_email text := public.normalizar_email(p_email);
BEGIN
  PERFORM public.exigir_administrador();
  PERFORM public.validar_perfis_pessoa(p_perfis);
  SELECT * INTO u FROM public.usuarios WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR u.oid_entra = 'sistema' THEN
    RAISE EXCEPTION 'Usuário não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF btrim(coalesce(p_nome, '')) = '' THEN
    RAISE EXCEPTION 'Informe o nome.' USING ERRCODE = 'EMB13';
  END IF;
  IF p_id = public.usuario_atual() AND (NOT p_administrador OR NOT p_ativo) THEN
    RAISE EXCEPTION 'Você não pode tirar o seu próprio acesso de administrador nem se desativar.'
      USING ERRCODE = 'EMB13';
  END IF;
  -- Depois de vinculado, o e-mail não muda (a conta Microsoft já está ligada ao cadastro).
  IF u.oid_entra IS NOT NULL AND v_email <> u.email THEN
    RAISE EXCEPTION 'O e-mail não pode ser trocado depois do primeiro login. Desvincule a conta Microsoft antes.'
      USING ERRCODE = 'EMB13';
  END IF;

  UPDATE public.usuarios
     SET email = v_email, nome = left(btrim(p_nome), 200), perfis = coalesce(p_perfis, '{}'),
         administrador = p_administrador, ativo = p_ativo
   WHERE id = p_id;

  IF NOT p_ativo OR (cardinality(coalesce(p_perfis, '{}')) = 0 AND NOT p_administrador) THEN
    PERFORM public.encerrar_sessoes_usuario(p_id, CASE WHEN p_ativo THEN 'sem_perfil' ELSE 'desativado' END);
  END IF;
END $$;

-- Desfaz o vínculo com a conta Microsoft (ex.: a conta da pessoa foi recriada no
-- Microsoft 365). No próximo login, a conta com o e-mail cadastrado é vinculada de novo.
CREATE OR REPLACE FUNCTION public.usuario_desvincular(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.exigir_administrador();
  IF p_id = public.usuario_atual() THEN
    RAISE EXCEPTION 'Você não pode desvincular a sua própria conta.' USING ERRCODE = 'EMB13';
  END IF;
  UPDATE public.usuarios SET oid_entra = NULL, vinculado_em = NULL
   WHERE id = p_id AND oid_entra IS DISTINCT FROM 'sistema';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuário não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.encerrar_sessoes_usuario(p_id, 'desvinculado');
END $$;

-- ------------------------------------------------------------
-- SOMENTE O DONO DO BANCO (app_owner): primeiro administrador
-- (scripts/criar-administrador.ts), login de teste local e testes.
-- Não é concedida ao app_runtime.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.usuario_definir_pelo_dono(
  p_email text, p_nome text, p_perfis public.perfil[], p_administrador boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid; v_email text := public.normalizar_email(p_email);
BEGIN
  PERFORM public.validar_perfis_pessoa(p_perfis);
  INSERT INTO public.usuarios (oid_entra, nome, email, perfis, administrador, ativo)
  VALUES (NULL, left(btrim(p_nome), 200), v_email, coalesce(p_perfis, '{}'),
          coalesce(p_administrador, false), true)
  ON CONFLICT (lower(email)) DO UPDATE
    SET nome = EXCLUDED.nome, perfis = EXCLUDED.perfis,
        administrador = EXCLUDED.administrador, ativo = true
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- ------------------------------------------------------------
-- PERMISSÕES
-- ------------------------------------------------------------
REVOKE ALL ON FUNCTION
  public.e_administrador(),
  public.exigir_administrador(),
  public.usuario_entrar(text, text),
  public.encerrar_sessoes_usuario(uuid, text),
  public.usuario_cadastrar(text, text, public.perfil[], boolean),
  public.usuario_alterar(uuid, text, text, public.perfil[], boolean, boolean),
  public.usuario_desvincular(uuid),
  public.usuario_definir_pelo_dono(text, text, public.perfil[], boolean)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  public.e_administrador(),
  public.exigir_administrador(),
  public.usuario_entrar(text, text),
  public.usuario_cadastrar(text, text, public.perfil[], boolean),
  public.usuario_alterar(uuid, text, text, public.perfil[], boolean, boolean),
  public.usuario_desvincular(uuid)
TO app_runtime;
