-- ============================================================
-- 0019 — Valor original do contrato + custos por aditivo
--
-- CORREÇÃO: ao assinar um aditivo, o sistema recalculava o valor do contrato só pela soma dos
-- itens e apagava o valor original quando o contrato não tinha itens detalhados.
-- Agora:
--   * contratos.valor_original = o valor do contrato como foi assinado (digitado pelo usuário;
--     nunca é recalculado a partir dos itens).
--   * contratos.valor_total = valor ATUAL = original + efeito dos aditivos assinados
--     (mantido por public.contrato_recalcular_valor).
-- * contrato_custos.aditivo_id: rubrica de custo que pertence a um aditivo (nulo = contrato original).
-- ============================================================

ALTER TABLE public.contratos
  ADD COLUMN valor_original numeric(14,2) CHECK (valor_original IS NULL OR valor_original > 0);

-- Ao criar o contrato, o valor original é o valor informado.
CREATE OR REPLACE FUNCTION public.contrato_valor_original_padrao()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.valor_original IS NULL THEN NEW.valor_original := NEW.valor_total; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contratos_1_valor_original BEFORE INSERT ON public.contratos
  FOR EACH ROW EXECUTE FUNCTION public.contrato_valor_original_padrao();

ALTER TABLE public.contrato_custos
  ADD COLUMN aditivo_id uuid REFERENCES public.contrato_aditivos(id);
CREATE INDEX contrato_custos_aditivo_idx ON public.contrato_custos (aditivo_id) WHERE aditivo_id IS NOT NULL;
CREATE TRIGGER contrato_custos_2_aditivo BEFORE INSERT OR UPDATE ON public.contrato_custos
  FOR EACH ROW EXECUTE FUNCTION public.aditivo_mesmo_contrato();

-- Valor atual = original + itens vigentes de aditivos assinados
--               + mudança de valor dos itens do contrato original (já aplicada ao assinar).
CREATE OR REPLACE FUNCTION public.contrato_recalcular_valor(p_contrato uuid)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_orig numeric; v_novos numeric; v_mudancas numeric;
BEGIN
  SELECT valor_original INTO v_orig FROM public.contratos WHERE id = p_contrato;
  IF v_orig IS NULL THEN RETURN; END IF;

  SELECT coalesce(sum(i.valor), 0) INTO v_novos
  FROM public.contrato_itens i JOIN public.contrato_aditivos ad ON ad.id = i.aditivo_id
  WHERE i.contrato_id = p_contrato AND i.ativo AND ad.situacao = 'assinado';

  SELECT coalesce(sum(i.valor - coalesce(
           (SELECT a.valor_anterior FROM public.contrato_aditivo_ajustes a
            JOIN public.contrato_aditivos ad ON ad.id = a.aditivo_id
            WHERE a.item_id = i.id AND a.ativo AND ad.situacao = 'assinado' AND a.valor_anterior IS NOT NULL
            ORDER BY ad.numero LIMIT 1), i.valor)), 0) INTO v_mudancas
  FROM public.contrato_itens i
  WHERE i.contrato_id = p_contrato AND i.ativo AND i.aditivo_id IS NULL;

  UPDATE public.contratos SET valor_total = greatest(v_orig + v_novos + v_mudancas, 0.01)
  WHERE id = p_contrato;
END $$;

-- Recupera o valor original: é o valor com que o contrato foi cadastrado (guardado na auditoria).
ALTER TABLE public.contratos NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.contrato_itens NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.contrato_aditivos NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.contrato_aditivo_ajustes NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.auditoria NO FORCE ROW LEVEL SECURITY;

UPDATE public.contratos c SET valor_original = coalesce(
  (SELECT (a.depois ->> 'valor_total')::numeric FROM public.auditoria a
   WHERE a.entidade = 'contratos' AND a.entidade_id = c.id AND a.acao = 'inclusao'
   ORDER BY a.criado_em LIMIT 1),
  c.valor_total);
ALTER TABLE public.contratos ALTER COLUMN valor_original SET NOT NULL;
SELECT public.contrato_recalcular_valor(id) FROM public.contratos;

ALTER TABLE public.contratos FORCE ROW LEVEL SECURITY;
ALTER TABLE public.contrato_itens FORCE ROW LEVEL SECURITY;
ALTER TABLE public.contrato_aditivos FORCE ROW LEVEL SECURITY;
ALTER TABLE public.contrato_aditivo_ajustes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.auditoria FORCE ROW LEVEL SECURITY;

GRANT EXECUTE ON FUNCTION public.contrato_recalcular_valor(uuid) TO app_runtime;
