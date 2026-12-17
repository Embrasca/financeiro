-- ============================================================
-- 0012 — Meu perfil (dados pessoais de exibição)
--
-- * Cada pessoa edita o PRÓPRIO perfil: função na equipe, telefone e avatar
--   (cor da paleta ou foto pequena). Nome e e-mail vêm do login Microsoft e
--   continuam somente leitura.
-- * A foto é reduzida no navegador (JPEG pequeno) e guardada aqui mesmo,
--   sem SharePoint. Limite: ~60 mil caracteres.
-- * Tabela separada de `usuarios` (que só muda pelo login) e sem trilha de
--   auditoria: são dados cosméticos e a foto pesaria na auditoria.
-- ============================================================

CREATE TABLE public.perfis_usuario (
  usuario_id uuid PRIMARY KEY REFERENCES public.usuarios(id),
  funcao text CHECK (funcao IS NULL OR length(trim(funcao)) BETWEEN 1 AND 60),
  telefone text CHECK (telefone IS NULL OR length(trim(telefone)) BETWEEN 8 AND 30),
  avatar_cor text CHECK (avatar_cor IS NULL OR avatar_cor IN
    ('azul', 'verde', 'roxo', 'laranja', 'rosa', 'vermelho', 'cinza', 'ciano')),
  avatar_foto text CHECK (avatar_foto IS NULL OR (
    avatar_foto LIKE 'data:image/jpeg;base64,%' AND length(avatar_foto) <= 60000)),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.perfis_usuario_carimbar()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.atualizado_em := now();
  RETURN NEW;
END $$;
CREATE TRIGGER perfis_usuario_carimbar BEFORE INSERT OR UPDATE ON public.perfis_usuario
  FOR EACH ROW EXECUTE FUNCTION public.perfis_usuario_carimbar();
CREATE TRIGGER perfis_usuario_sem_exclusao BEFORE DELETE ON public.perfis_usuario
  FOR EACH ROW EXECUTE FUNCTION public.proibir_exclusao();
CREATE TRIGGER perfis_usuario_sem_truncate BEFORE TRUNCATE ON public.perfis_usuario
  FOR EACH STATEMENT EXECUTE FUNCTION public.proibir_exclusao();

ALTER TABLE public.perfis_usuario ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perfis_usuario FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.perfis_usuario FROM PUBLIC;
GRANT SELECT ON public.perfis_usuario TO app_backup;

-- Quem tem sessão vê (para mostrar avatares); cada um grava só o seu.
CREATE POLICY "perfis_usuario: leitura" ON public.perfis_usuario FOR SELECT TO app_runtime
  USING ((SELECT public.usuario_atual()) IS NOT NULL);
CREATE POLICY "perfis_usuario: inclui o próprio" ON public.perfis_usuario FOR INSERT TO app_runtime
  WITH CHECK (usuario_id = (SELECT public.usuario_atual()));
CREATE POLICY "perfis_usuario: altera o próprio" ON public.perfis_usuario FOR UPDATE TO app_runtime
  USING (usuario_id = (SELECT public.usuario_atual()))
  WITH CHECK (usuario_id = (SELECT public.usuario_atual()));

GRANT SELECT, INSERT, UPDATE ON public.perfis_usuario TO app_runtime;
