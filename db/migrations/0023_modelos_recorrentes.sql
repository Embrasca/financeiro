-- ============================================================
-- 0023 — Modelos recorrentes (despesas e receitas que se repetem todo mês)
--
-- * O modelo guarda: quem, o quê, categoria, dia do vencimento, valor (fixo ou "a definir"),
--   início e fim (opcional) e se está ativo (pausar sem apagar).
-- * `recorrencia_gerar(até)` cria, para cada modelo ativo, a conta "prevista" de cada mês
--   entre o início e o mês pedido. É segura para rodar quantas vezes quiser: cada modelo gera
--   no máximo UMA conta por mês (índice único), mesmo que a conta gerada seja cancelada depois.
-- * Mês com competência fechada é pulado. Dia 31 vira o último dia dos meses menores.
-- * Mudar o modelo vale para os meses ainda não gerados; contas já geradas não mudam.
-- * Roda com a permissão de quem chama (financeiro).
-- ============================================================

CREATE TABLE public.modelos_recorrentes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  natureza public.natureza_titulo NOT NULL,
  parceiro_id uuid NOT NULL REFERENCES public.parceiros(id),
  descricao text NOT NULL CHECK (length(trim(descricao)) BETWEEN 2 AND 200),
  categoria_id uuid NOT NULL REFERENCES public.categorias(id),
  centro_custo_id uuid REFERENCES public.centros_custo(id),
  dia_vencimento smallint NOT NULL CHECK (dia_vencimento BETWEEN 1 AND 31),
  valor_bruto numeric(14,2) NOT NULL DEFAULT 0 CHECK (valor_bruto >= 0),
  valor_a_definir boolean NOT NULL DEFAULT false,
  data_inicio date NOT NULL CHECK (extract(day FROM data_inicio) = 1),
  data_fim date CHECK (data_fim IS NULL OR data_fim >= data_inicio),
  ativo boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id),
  CONSTRAINT modelos_valor CHECK (
    (valor_a_definir AND valor_bruto = 0) OR (NOT valor_a_definir AND valor_bruto > 0)
  )
);
CREATE INDEX modelos_recorrentes_ativo_idx ON public.modelos_recorrentes (ativo);

CREATE OR REPLACE FUNCTION public.modelos_recorrentes_protegidos()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.natureza <> OLD.natureza THEN
    RAISE EXCEPTION 'A natureza do modelo não pode mudar.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER modelos_recorrentes_protegidos BEFORE UPDATE ON public.modelos_recorrentes
  FOR EACH ROW EXECUTE FUNCTION public.modelos_recorrentes_protegidos();
CREATE TRIGGER modelos_recorrentes_carimbar BEFORE INSERT OR UPDATE ON public.modelos_recorrentes
  FOR EACH ROW EXECUTE FUNCTION public.carimbar();
CREATE TRIGGER modelos_recorrentes_sem_exclusao BEFORE DELETE ON public.modelos_recorrentes
  FOR EACH ROW EXECUTE FUNCTION public.proibir_exclusao();
CREATE TRIGGER modelos_recorrentes_sem_truncate BEFORE TRUNCATE ON public.modelos_recorrentes
  FOR EACH STATEMENT EXECUTE FUNCTION public.proibir_exclusao();
CREATE TRIGGER modelos_recorrentes_auditar AFTER INSERT OR UPDATE ON public.modelos_recorrentes
  FOR EACH ROW EXECUTE FUNCTION public.auditar();

ALTER TABLE public.modelos_recorrentes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.modelos_recorrentes FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.modelos_recorrentes FROM PUBLIC;
GRANT SELECT ON public.modelos_recorrentes TO app_backup;
GRANT SELECT, INSERT, UPDATE ON public.modelos_recorrentes TO app_runtime;
CREATE POLICY "modelos_recorrentes: leitura" ON public.modelos_recorrentes FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro()));
CREATE POLICY "modelos_recorrentes: financeiro inclui" ON public.modelos_recorrentes FOR INSERT TO app_runtime
  WITH CHECK ((SELECT public.tem_perfil('financeiro')));
CREATE POLICY "modelos_recorrentes: financeiro altera" ON public.modelos_recorrentes FOR UPDATE TO app_runtime
  USING ((SELECT public.tem_perfil('financeiro'))) WITH CHECK ((SELECT public.tem_perfil('financeiro')));

-- Ligação da conta gerada com o modelo: no máximo uma conta por modelo e mês.
ALTER TABLE public.titulos ADD COLUMN modelo_recorrente_id uuid REFERENCES public.modelos_recorrentes(id);
CREATE UNIQUE INDEX titulos_modelo_mes_uq ON public.titulos (modelo_recorrente_id, competencia)
  WHERE modelo_recorrente_id IS NOT NULL;

-- Gera as contas dos modelos ativos até o mês de `p_ate` (inclusive). Devolve quantas criou.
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
                                    origem, modelo_recorrente_id)
        VALUES (m.natureza, m.parceiro_id, m.descricao, m.categoria_id, m.centro_custo_id,
                v_mes, least(v_mes + (m.dia_vencimento - 1), v_ultimo), m.valor_bruto, m.valor_a_definir,
                'recorrencia', m.id)
        ON CONFLICT (modelo_recorrente_id, competencia) WHERE modelo_recorrente_id IS NOT NULL DO NOTHING;
        GET DIAGNOSTICS v_n = ROW_COUNT;
        v_criadas := v_criadas + v_n;
      EXCEPTION WHEN SQLSTATE 'EMB02' THEN
        NULL; -- competência fechada: pula este mês
      END;
    END LOOP;
  END LOOP;
  RETURN v_criadas;
END $$;
GRANT EXECUTE ON FUNCTION public.recorrencia_gerar(date) TO app_runtime;
