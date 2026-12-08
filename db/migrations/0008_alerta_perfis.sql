-- ============================================================
-- 0008 — Alerta quando perfis ou o papel de administrador mudam
--
-- O administrador de acessos pode dar perfis financeiros a qualquer pessoa,
-- inclusive a si mesmo (DECISOES D36). A auditoria já registra a mudança;
-- este alerta avisa na hora o aprovador e a TI (revisão OWASP de 08/12/2026, A04/A09).
-- ============================================================

CREATE OR REPLACE FUNCTION public.usuarios_alertar_perfis()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_autor uuid := public.usuario_atual();
  v_proprio boolean := v_autor IS NOT NULL AND v_autor = NEW.id;
  v_antes text;
  v_depois text;
BEGIN
  IF NEW.oid_entra = 'sistema' THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE'
     AND NEW.perfis = OLD.perfis AND NEW.administrador = OLD.administrador THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'INSERT' AND cardinality(NEW.perfis) = 0 AND NOT NEW.administrador THEN
    RETURN NULL;
  END IF;

  v_depois := array_to_string(NEW.perfis::text[], ', ')
              || CASE WHEN NEW.administrador THEN ' + administrador' ELSE '' END;
  v_antes := CASE WHEN TG_OP = 'INSERT' THEN '(novo cadastro)'
             ELSE array_to_string(OLD.perfis::text[], ', ')
                  || CASE WHEN OLD.administrador THEN ' + administrador' ELSE '' END END;

  PERFORM public.alerta_registrar(
    'perfis_alterados',
    'critico',
    CASE WHEN v_proprio THEN 'Administrador alterou os próprios perfis'
         ELSE 'Perfis de acesso alterados' END,
    format('%s (%s): %s → %s', NEW.nome, NEW.email,
           coalesce(nullif(v_antes, ''), 'nenhum'), coalesce(nullif(v_depois, ''), 'nenhum')),
    'usuarios', NEW.id, '{aprovador,ti}');
  RETURN NULL;
END $$;

CREATE TRIGGER usuarios_alertar_perfis AFTER INSERT OR UPDATE OF perfis, administrador
  ON public.usuarios FOR EACH ROW EXECUTE FUNCTION public.usuarios_alertar_perfis();

REVOKE ALL ON FUNCTION public.usuarios_alertar_perfis() FROM PUBLIC;
