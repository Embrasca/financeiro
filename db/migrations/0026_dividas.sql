-- ============================================================
-- 0026 — Dívidas e plano de parcelamento (impostos atrasados, bancos, fornecedores)
--
-- * Dívida: credor, tipo, categoria, valor total (pode ficar "a definir") e observação.
-- * Plano de parcelamento: `divida_gerar_parcelas` cria as parcelas como contas a pagar
--   (origem 'divida'), uma por mês, no mesmo dia do 1º vencimento. Só gera se a dívida
--   ainda não tem parcela ativa (parcela cancelada libera um novo plano).
-- * Saldo devedor: sem plano = valor total; com plano = parcelas ainda não pagas.
--   "Encargos" = total das parcelas − valor total da dívida (juros, multa).
-- ============================================================

CREATE TABLE public.dividas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 2 AND 120),
  tipo text NOT NULL CHECK (tipo IN ('imposto', 'banco', 'fornecedor', 'outro')),
  parceiro_id uuid NOT NULL REFERENCES public.parceiros(id),
  categoria_id uuid NOT NULL REFERENCES public.categorias(id),
  valor_total numeric(14,2) CHECK (valor_total IS NULL OR valor_total > 0),
  ativa boolean NOT NULL DEFAULT true,
  observacao text CHECK (observacao IS NULL OR length(observacao) <= 500),
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id)
);

CREATE TRIGGER dividas_carimbar BEFORE INSERT OR UPDATE ON public.dividas
  FOR EACH ROW EXECUTE FUNCTION public.carimbar();
CREATE TRIGGER dividas_sem_exclusao BEFORE DELETE ON public.dividas
  FOR EACH ROW EXECUTE FUNCTION public.proibir_exclusao();
CREATE TRIGGER dividas_sem_truncate BEFORE TRUNCATE ON public.dividas
  FOR EACH STATEMENT EXECUTE FUNCTION public.proibir_exclusao();
CREATE TRIGGER dividas_auditar AFTER INSERT OR UPDATE ON public.dividas
  FOR EACH ROW EXECUTE FUNCTION public.auditar();

ALTER TABLE public.dividas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dividas FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.dividas FROM PUBLIC;
GRANT SELECT ON public.dividas TO app_backup;
GRANT SELECT, INSERT, UPDATE ON public.dividas TO app_runtime;
CREATE POLICY "dividas: leitura" ON public.dividas FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro()));
CREATE POLICY "dividas: financeiro inclui" ON public.dividas FOR INSERT TO app_runtime
  WITH CHECK ((SELECT public.tem_perfil('financeiro')));
CREATE POLICY "dividas: financeiro altera" ON public.dividas FOR UPDATE TO app_runtime
  USING ((SELECT public.tem_perfil('financeiro'))) WITH CHECK ((SELECT public.tem_perfil('financeiro')));

-- Ligação da parcela (conta a pagar) com a dívida.
ALTER TABLE public.titulos
  ADD COLUMN divida_id uuid REFERENCES public.dividas(id),
  ADD COLUMN divida_parcela smallint CHECK (divida_parcela IS NULL OR divida_parcela > 0);
ALTER TABLE public.titulos DROP CONSTRAINT titulos_origem_check;
ALTER TABLE public.titulos ADD CONSTRAINT titulos_origem_check
  CHECK (origem IN ('manual', 'importacao', 'recorrencia', 'contrato', 'caixa_entrada', 'divida'));
ALTER TABLE public.titulos ADD CONSTRAINT titulos_divida_parcela_junto
  CHECK ((divida_id IS NULL) = (divida_parcela IS NULL));
CREATE INDEX titulos_divida_idx ON public.titulos (divida_id) WHERE divida_id IS NOT NULL;

-- Resumo por dívida (parcelas canceladas não contam).
CREATE VIEW public.dividas_resumo WITH (security_invoker = true) AS
SELECT d.id,
       coalesce(p.qtd, 0)::int AS parcelas_qtd,
       coalesce(p.pagas, 0)::int AS parcelas_pagas,
       coalesce(p.total, 0) AS parcelado_total,
       coalesce(p.aberto, 0) AS parcelado_aberto,
       CASE WHEN coalesce(p.qtd, 0) = 0 THEN coalesce(d.valor_total, 0) ELSE p.aberto END AS saldo_devedor
FROM public.dividas d
LEFT JOIN LATERAL (
  SELECT count(*) AS qtd,
         count(*) FILTER (WHERE t.situacao = 'paga') AS pagas,
         sum(t.valor_bruto) AS total,
         coalesce(sum(t.valor_bruto) FILTER (WHERE t.situacao <> 'paga'), 0) AS aberto
  FROM public.titulos t WHERE t.divida_id = d.id AND t.situacao <> 'cancelada') p ON true;
GRANT SELECT ON public.dividas_resumo TO app_runtime, app_backup;

-- Cria o plano de parcelamento. Devolve quantas parcelas criou.
CREATE OR REPLACE FUNCTION public.divida_gerar_parcelas(
  p_divida uuid, p_parcelas integer, p_valor_parcela numeric, p_primeiro date)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  d public.dividas%ROWTYPE;
  i integer;
  v_mes date;
  v_ultimo date;
  v_venc date;
BEGIN
  IF p_parcelas IS NULL OR p_parcelas < 1 OR p_parcelas > 240 THEN
    RAISE EXCEPTION 'O número de parcelas deve ser de 1 a 240.' USING ERRCODE = '23514';
  END IF;
  IF p_valor_parcela IS NULL OR p_valor_parcela <= 0 THEN
    RAISE EXCEPTION 'Informe o valor da parcela.' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO d FROM public.dividas WHERE id = p_divida;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dívida não encontrada.' USING ERRCODE = '23514';
  END IF;
  PERFORM 1 FROM public.dividas WHERE id = p_divida FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.titulos WHERE divida_id = p_divida AND situacao <> 'cancelada') THEN
    RAISE EXCEPTION 'Esta dívida já tem um plano de parcelamento ativo.' USING ERRCODE = '23514';
  END IF;
  IF NOT d.ativa THEN
    RAISE EXCEPTION 'Dívida encerrada não aceita plano.' USING ERRCODE = '23514';
  END IF;
  FOR i IN 1..p_parcelas LOOP
    v_mes := (date_trunc('month', p_primeiro::timestamp) + make_interval(months => i - 1))::date;
    v_ultimo := (date_trunc('month', v_mes::timestamp) + interval '1 month - 1 day')::date;
    v_venc := least(v_mes + (extract(day FROM p_primeiro)::int - 1), v_ultimo);
    INSERT INTO public.titulos (natureza, parceiro_id, descricao, categoria_id, competencia, vencimento,
                                valor_bruto, valor_a_definir, origem, divida_id, divida_parcela)
    VALUES ('pagar', d.parceiro_id,
            left(d.nome, 170) || ' — parcela ' || i || '/' || p_parcelas,
            d.categoria_id, v_mes, v_venc, p_valor_parcela, false, 'divida', p_divida,
            (SELECT coalesce(max(divida_parcela), 0) + 1 FROM public.titulos WHERE divida_id = p_divida));
  END LOOP;
  RETURN p_parcelas;
END $$;
GRANT EXECUTE ON FUNCTION public.divida_gerar_parcelas(uuid, integer, numeric, date) TO app_runtime;
