-- ============================================================
-- 0009 — Categorias cadastráveis antes do plano de contas (DECISOES D44)
--
-- * conta_contabil_id passa a ser opcional: a categoria fica "pendente de
--   conta" até o contador definir o de-para. Quando informada, a conta
--   continua tendo de ser analítica e ativa (EMB04).
-- * A TI também cadastra e altera categorias (além de financeiro e contador),
--   como já faz com as regras de aprovação. Tudo fica na auditoria.
-- * Uso de categoria sem conta em título/lançamento será recusado (EMB05)
--   pelos triggers da Fase 2.
-- ============================================================

ALTER TABLE public.categorias ALTER COLUMN conta_contabil_id DROP NOT NULL;

DROP TRIGGER categorias_conta_utilizavel ON public.categorias;
CREATE TRIGGER categorias_conta_utilizavel BEFORE INSERT OR UPDATE ON public.categorias
  FOR EACH ROW EXECUTE FUNCTION public.exigir_conta_utilizavel('conta_contabil_id', 'opcional');

DROP POLICY "categorias: financeiro e contador incluem" ON public.categorias;
DROP POLICY "categorias: financeiro e contador alteram" ON public.categorias;
CREATE POLICY "categorias: financeiro, contador e ti incluem" ON public.categorias
  FOR INSERT TO app_runtime
  WITH CHECK ((SELECT public.tem_algum_perfil(ARRAY['financeiro','contador','ti'])));
CREATE POLICY "categorias: financeiro, contador e ti alteram" ON public.categorias
  FOR UPDATE TO app_runtime
  USING ((SELECT public.tem_algum_perfil(ARRAY['financeiro','contador','ti'])))
  WITH CHECK ((SELECT public.tem_algum_perfil(ARRAY['financeiro','contador','ti'])));
