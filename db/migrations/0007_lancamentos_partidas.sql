-- ============================================================
-- 0007 — Lançamentos contábeis em partidas dobradas
--
-- Garantias do banco (não dependem da aplicação):
--   * débito = crédito em cada lançamento, conferido no COMMIT
--     (CONSTRAINT TRIGGER DEFERRABLE INITIALLY DEFERRED — DECISOES D11);
--   * ao menos uma partida a débito e uma a crédito;
--   * partidas só entram na MESMA transação que criou o lançamento
--     (depois do COMMIT o lançamento está fechado);
--   * lançamento e partidas não são alterados nem excluídos: correção é estorno;
--   * o estorno inverte exatamente as partidas do original, uma única vez;
--   * competência fechada recusa lançamento (EMB02);
--   * conta contábil analítica e ativa (EMB04);
--   * quem lança o quê: automático = financeiro/sistema; ajuste = contador;
--     estorno = o mesmo perfil que pode lançar o tipo original;
--   * auditoria de toda inclusão/alteração; RLS forçado.
--
-- Novo código de erro: EMB14 estorno inválido.
-- ============================================================

CREATE TYPE public.tipo_lancamento AS ENUM ('automatico', 'ajuste', 'estorno');

CREATE TABLE public.lancamentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  numero bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  data date NOT NULL,
  competencia date GENERATED ALWAYS AS ((date_trunc('month', data::timestamp))::date) STORED,
  historico text NOT NULL CHECK (length(trim(historico)) BETWEEN 3 AND 500),
  tipo public.tipo_lancamento NOT NULL,
  origem text NOT NULL CHECK (origem IN ('titulo', 'baixa', 'transferencia', 'extrato', 'ajuste', 'estorno')),
  origem_id uuid,
  documento text CHECK (documento IS NULL OR length(documento) BETWEEN 1 AND 60),
  estorno_de_id uuid UNIQUE REFERENCES public.lancamentos(id),
  motivo_estorno text,
  lote_exportacao_id uuid,
  transacao_criacao xid8 NOT NULL DEFAULT pg_current_xact_id(),
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id),
  CONSTRAINT lancamentos_tipo_origem CHECK (
    (tipo = 'automatico' AND origem IN ('titulo', 'baixa', 'transferencia', 'extrato')
       AND origem_id IS NOT NULL AND estorno_de_id IS NULL AND motivo_estorno IS NULL)
    OR (tipo = 'ajuste' AND origem = 'ajuste' AND estorno_de_id IS NULL AND motivo_estorno IS NULL)
    OR (tipo = 'estorno' AND origem = 'estorno' AND estorno_de_id IS NOT NULL
       AND length(trim(coalesce(motivo_estorno, ''))) BETWEEN 10 AND 500)
  ),
  CONSTRAINT lancamentos_estorno_de_outro CHECK (estorno_de_id IS DISTINCT FROM id)
);
CREATE INDEX lancamentos_competencia_idx ON public.lancamentos (competencia, data);
CREATE INDEX lancamentos_origem_idx ON public.lancamentos (origem, origem_id);

CREATE TABLE public.partidas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lancamento_id uuid NOT NULL REFERENCES public.lancamentos(id),
  ordem smallint NOT NULL CHECK (ordem BETWEEN 1 AND 500),
  conta_contabil_id uuid NOT NULL REFERENCES public.contas_contabeis(id),
  centro_custo_id uuid REFERENCES public.centros_custo(id),
  natureza public.natureza_conta NOT NULL,
  valor numeric(14,2) NOT NULL CHECK (valor > 0),
  historico text CHECK (historico IS NULL OR length(historico) <= 500),
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id),
  UNIQUE (lancamento_id, ordem)
);
CREATE INDEX partidas_conta_idx ON public.partidas (conta_contabil_id);

-- ------------------------------------------------------------
-- Inclusão do lançamento: perfil conforme o tipo; estorno válido.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lancamentos_preparar()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_original public.tipo_lancamento;
BEGIN
  NEW.transacao_criacao := pg_current_xact_id();
  NEW.lote_exportacao_id := NULL;

  IF NEW.tipo = 'automatico' AND NOT public.tem_algum_perfil(ARRAY['financeiro','sistema']) THEN
    RAISE EXCEPTION 'Lançamentos automáticos são gerados pelas operações do financeiro.' USING ERRCODE = 'EMB12';
  ELSIF NEW.tipo = 'ajuste' AND NOT public.tem_perfil('contador') THEN
    RAISE EXCEPTION 'Somente o contador faz lançamentos de ajuste.' USING ERRCODE = 'EMB12';
  ELSIF NEW.tipo = 'estorno' THEN
    SELECT tipo INTO v_original FROM public.lancamentos WHERE id = NEW.estorno_de_id;
    IF v_original IS NULL THEN
      RAISE EXCEPTION 'Lançamento a estornar não encontrado.' USING ERRCODE = 'EMB14';
    ELSIF v_original = 'estorno' THEN
      RAISE EXCEPTION 'Um estorno não pode ser estornado; faça um novo lançamento.' USING ERRCODE = 'EMB14';
    ELSIF v_original = 'ajuste' AND NOT public.tem_perfil('contador') THEN
      RAISE EXCEPTION 'Somente o contador estorna lançamentos de ajuste.' USING ERRCODE = 'EMB12';
    ELSIF v_original = 'automatico' AND NOT public.tem_algum_perfil(ARRAY['financeiro','sistema']) THEN
      RAISE EXCEPTION 'Lançamentos automáticos são estornados pelas operações do financeiro.' USING ERRCODE = 'EMB12';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- Lançamento não muda. Única exceção: marcar o lote de exportação, uma vez.
CREATE OR REPLACE FUNCTION public.lancamentos_imutavel()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.data, NEW.historico, NEW.tipo, NEW.origem, NEW.origem_id, NEW.documento,
      NEW.estorno_de_id, NEW.motivo_estorno, NEW.transacao_criacao, NEW.numero)
     IS DISTINCT FROM
     (OLD.data, OLD.historico, OLD.tipo, OLD.origem, OLD.origem_id, OLD.documento,
      OLD.estorno_de_id, OLD.motivo_estorno, OLD.transacao_criacao, OLD.numero)
     OR (OLD.lote_exportacao_id IS NOT NULL AND NEW.lote_exportacao_id IS DISTINCT FROM OLD.lote_exportacao_id)
  THEN
    RAISE EXCEPTION 'Lançamentos não podem ser alterados: faça um estorno.' USING ERRCODE = 'EMB01';
  END IF;
  RETURN NEW;
END $$;

-- Partidas só junto com o lançamento (mesma transação) e nunca alteradas.
CREATE OR REPLACE FUNCTION public.partidas_preparar()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Partidas não podem ser alteradas: faça um estorno.' USING ERRCODE = 'EMB01';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.lancamentos
    WHERE id = NEW.lancamento_id AND transacao_criacao = pg_current_xact_id()
  ) THEN
    RAISE EXCEPTION 'Partidas só podem ser incluídas junto com o lançamento, na mesma operação.'
      USING ERRCODE = 'EMB01';
  END IF;
  RETURN NEW;
END $$;

-- ------------------------------------------------------------
-- Conferência no COMMIT: débito = crédito e estorno espelhado.
-- SECURITY DEFINER para enxergar todas as partidas, independentemente do RLS.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lancamento_conferir(p_lancamento uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_numero bigint; v_estorno_de uuid;
  v_debitos numeric; v_creditos numeric; v_diferencas int;
BEGIN
  SELECT numero, estorno_de_id INTO v_numero, v_estorno_de
  FROM public.lancamentos WHERE id = p_lancamento;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT sum(valor) FILTER (WHERE natureza = 'D'), sum(valor) FILTER (WHERE natureza = 'C')
  INTO v_debitos, v_creditos
  FROM public.partidas WHERE lancamento_id = p_lancamento;

  IF v_debitos IS NULL OR v_creditos IS NULL THEN
    RAISE EXCEPTION 'Lançamento nº % precisa de ao menos uma partida a débito e uma a crédito.', v_numero
      USING ERRCODE = 'EMB03';
  END IF;
  IF v_debitos <> v_creditos THEN
    RAISE EXCEPTION 'Lançamento nº % desbalanceado: débitos % e créditos %.', v_numero,
      to_char(v_debitos, 'FM999G999G999G990D00'), to_char(v_creditos, 'FM999G999G999G990D00')
      USING ERRCODE = 'EMB03';
  END IF;

  IF v_estorno_de IS NOT NULL THEN
    SELECT count(*) INTO v_diferencas FROM (
      (SELECT conta_contabil_id, centro_custo_id,
              CASE natureza WHEN 'D' THEN 'C' ELSE 'D' END AS natureza, valor
         FROM public.partidas WHERE lancamento_id = v_estorno_de
       EXCEPT ALL
       SELECT conta_contabil_id, centro_custo_id, natureza::text, valor
         FROM public.partidas WHERE lancamento_id = p_lancamento)
      UNION ALL
      (SELECT conta_contabil_id, centro_custo_id, natureza::text, valor
         FROM public.partidas WHERE lancamento_id = p_lancamento
       EXCEPT ALL
       SELECT conta_contabil_id, centro_custo_id,
              CASE natureza WHEN 'D' THEN 'C' ELSE 'D' END, valor
         FROM public.partidas WHERE lancamento_id = v_estorno_de)
    ) d;
    IF v_diferencas > 0 THEN
      RAISE EXCEPTION 'O estorno nº % precisa inverter exatamente as partidas do lançamento original.', v_numero
        USING ERRCODE = 'EMB14';
    END IF;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.lancamentos_conferir_balanceamento()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.lancamento_conferir(NEW.id);
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.partidas_conferir_balanceamento()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.lancamento_conferir(NEW.lancamento_id);
  RETURN NULL;
END $$;

-- ------------------------------------------------------------
-- Estorno: cria o lançamento inverso (com as permissões de quem chama).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lancamento_estornar(p_lancamento uuid, p_motivo text, p_data date DEFAULT current_date)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid; v_original public.lancamentos%ROWTYPE;
BEGIN
  SELECT * INTO v_original FROM public.lancamentos WHERE id = p_lancamento;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lançamento a estornar não encontrado.' USING ERRCODE = 'EMB14';
  END IF;
  INSERT INTO public.lancamentos (data, historico, tipo, origem, origem_id, documento, estorno_de_id, motivo_estorno)
  VALUES (p_data, left(format('Estorno do lançamento nº %s: %s', v_original.numero, v_original.historico), 500),
          'estorno', 'estorno', v_original.origem_id, v_original.documento, v_original.id, p_motivo)
  RETURNING id INTO v_id;
  INSERT INTO public.partidas (lancamento_id, ordem, conta_contabil_id, centro_custo_id, natureza, valor, historico)
  SELECT v_id, ordem, conta_contabil_id, centro_custo_id,
         CASE natureza WHEN 'D' THEN 'C'::public.natureza_conta ELSE 'D'::public.natureza_conta END,
         valor, historico
  FROM public.partidas WHERE lancamento_id = v_original.id;
  RETURN v_id;
END $$;

-- ------------------------------------------------------------
-- TRIGGERS
-- ------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['lancamentos', 'partidas']
  LOOP
    EXECUTE format('CREATE TRIGGER %1$s_carimbar BEFORE INSERT OR UPDATE ON public.%1$I
                    FOR EACH ROW EXECUTE FUNCTION public.carimbar()', t);
    EXECUTE format('CREATE TRIGGER %1$s_sem_exclusao BEFORE DELETE ON public.%1$I
                    FOR EACH ROW EXECUTE FUNCTION public.proibir_exclusao()', t);
    EXECUTE format('CREATE TRIGGER %1$s_sem_truncate BEFORE TRUNCATE ON public.%1$I
                    FOR EACH STATEMENT EXECUTE FUNCTION public.proibir_exclusao()', t);
    EXECUTE format('CREATE TRIGGER %1$s_auditar AFTER INSERT OR UPDATE ON public.%1$I
                    FOR EACH ROW EXECUTE FUNCTION public.auditar()', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', t);
    EXECUTE format('GRANT SELECT ON public.%I TO app_backup', t);
  END LOOP;
END $$;

-- Prefixo "0" para rodar antes do carimbo (ordem alfabética dos triggers).
CREATE TRIGGER lancamentos_0_preparar BEFORE INSERT ON public.lancamentos
  FOR EACH ROW EXECUTE FUNCTION public.lancamentos_preparar();
CREATE TRIGGER lancamentos_0_imutavel BEFORE UPDATE ON public.lancamentos
  FOR EACH ROW EXECUTE FUNCTION public.lancamentos_imutavel();
CREATE TRIGGER lancamentos_periodo_aberto BEFORE INSERT OR UPDATE ON public.lancamentos
  FOR EACH ROW EXECUTE FUNCTION public.exigir_periodo_aberto('data');
CREATE TRIGGER partidas_0_preparar BEFORE INSERT OR UPDATE ON public.partidas
  FOR EACH ROW EXECUTE FUNCTION public.partidas_preparar();
CREATE TRIGGER partidas_conta_utilizavel BEFORE INSERT ON public.partidas
  FOR EACH ROW EXECUTE FUNCTION public.exigir_conta_utilizavel('conta_contabil_id');

CREATE CONSTRAINT TRIGGER lancamentos_balanceamento AFTER INSERT ON public.lancamentos
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.lancamentos_conferir_balanceamento();
CREATE CONSTRAINT TRIGGER partidas_balanceamento AFTER INSERT ON public.partidas
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.partidas_conferir_balanceamento();

-- ------------------------------------------------------------
-- POLÍTICAS RLS (o detalhe por tipo fica no trigger lancamentos_preparar)
-- ------------------------------------------------------------
CREATE POLICY "lancamentos: leitura" ON public.lancamentos FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro()));
CREATE POLICY "lancamentos: financeiro, contador e sistema incluem" ON public.lancamentos
  FOR INSERT TO app_runtime
  WITH CHECK ((SELECT public.tem_algum_perfil(ARRAY['financeiro','contador','sistema'])));
CREATE POLICY "lancamentos: contador e sistema marcam a exportação" ON public.lancamentos
  FOR UPDATE TO app_runtime
  USING ((SELECT public.tem_algum_perfil(ARRAY['contador','sistema'])))
  WITH CHECK ((SELECT public.tem_algum_perfil(ARRAY['contador','sistema'])));

CREATE POLICY "partidas: leitura" ON public.partidas FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro()));
CREATE POLICY "partidas: financeiro, contador e sistema incluem" ON public.partidas
  FOR INSERT TO app_runtime
  WITH CHECK ((SELECT public.tem_algum_perfil(ARRAY['financeiro','contador','sistema'])));

-- ------------------------------------------------------------
-- PERMISSÕES DO RUNTIME (sem DELETE; UPDATE só da coluna do lote)
-- ------------------------------------------------------------
GRANT SELECT, INSERT ON public.lancamentos, public.partidas TO app_runtime;
GRANT UPDATE (lote_exportacao_id) ON public.lancamentos TO app_runtime;

REVOKE ALL ON FUNCTION public.lancamento_conferir(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lancamentos_conferir_balanceamento() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.partidas_conferir_balanceamento() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lancamento_estornar(uuid, text, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lancamento_estornar(uuid, text, date) TO app_runtime;
