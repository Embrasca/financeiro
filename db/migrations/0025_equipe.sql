-- ============================================================
-- 0025 — Equipe: prestadores e colaboradores, um por um, com custo mensal recorrente
--
-- A equipe usa os modelos recorrentes (0023): cada pessoa é um modelo com `vinculo`
-- (pj, clt, juridico, outro), função e, se for o caso, o contrato ao qual o custo pertence.
-- A conta de cada mês é gerada como sempre (uma por modelo e mês) e já nasce ligada ao
-- contrato. Modelo comum (sem vínculo) continua aparecendo só em "Contas recorrentes".
-- ============================================================

ALTER TABLE public.modelos_recorrentes
  ADD COLUMN vinculo text CHECK (vinculo IS NULL OR vinculo IN ('pj', 'clt', 'juridico', 'outro')),
  ADD COLUMN funcao text CHECK (funcao IS NULL OR length(funcao) <= 120),
  ADD COLUMN contrato_id uuid REFERENCES public.contratos(id);

-- Mesma função da 0023, agora levando o contrato para a conta gerada.
CREATE OR REPLACE FUNCTION public.recorrencia_gerar(p_ate date)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  m public.modelos_recorrentes%ROWTYPE;
  v_mes date;
  v_ultimo date;
  v_criadas integer := 0;
  v_n integer;
BEGIN
  FOR m IN SELECT * FROM public.modelos_recorrentes WHERE ativo ORDER BY criado_em LOOP
    FOR v_mes IN
      SELECT d::date FROM generate_series(
        m.data_inicio::timestamp,
        least(date_trunc('month', p_ate::timestamp), coalesce(m.data_fim, 'infinity'::date)::timestamp),
        interval '1 month') d
    LOOP
      v_ultimo := (date_trunc('month', v_mes::timestamp) + interval '1 month - 1 day')::date;
      BEGIN
        INSERT INTO public.titulos (natureza, parceiro_id, descricao, categoria_id, centro_custo_id,
                                    competencia, vencimento, valor_bruto, valor_a_definir,
                                    origem, modelo_recorrente_id, contrato_id)
        VALUES (m.natureza, m.parceiro_id, m.descricao, m.categoria_id, m.centro_custo_id,
                v_mes, least(v_mes + (m.dia_vencimento - 1), v_ultimo), m.valor_bruto, m.valor_a_definir,
                'recorrencia', m.id, m.contrato_id)
        ON CONFLICT (modelo_recorrente_id, competencia) WHERE modelo_recorrente_id IS NOT NULL DO NOTHING;
        GET DIAGNOSTICS v_n = ROW_COUNT;
        v_criadas := v_criadas + v_n;
      EXCEPTION WHEN SQLSTATE 'EMB02' THEN
        NULL;
      END;
    END LOOP;
  END LOOP;
  RETURN v_criadas;
END $$;
