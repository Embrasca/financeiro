-- ============================================================
-- 0016 — Contratos com clientes: planejado x realizado
--
-- * contratos: cliente (parceiro), nome, nº, valor, vigência, situação, observação.
-- * contrato_custos: o que vai "sair" do contrato — prestadores, custos diretos
--   (softwares etc.), overhead (rateio interno), impostos, outros — com valor previsto.
--   "rateio" = custo interno alocado, que não vira conta a pagar (conta como realizado).
-- * titulos ganha: contrato_id (a receber = parcelas; a pagar = custos), contrato_custo_id
--   (qual rubrica), e o PLANEJADO da parcela (valor/vencimento do plano do contrato), que
--   continua guardado quando o recebimento real é diferente.
-- * Anexo do contrato (PDF) pelo SharePoint: entidade 'contrato' nos anexos.
-- ============================================================

CREATE TYPE public.situacao_contrato AS ENUM ('em_andamento', 'suspenso', 'encerrado');
CREATE TYPE public.tipo_custo_contrato AS ENUM ('prestador', 'direto', 'overhead', 'imposto', 'outro');

CREATE TABLE public.contratos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parceiro_id uuid NOT NULL REFERENCES public.parceiros(id),
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 2 AND 160),
  numero text CHECK (numero IS NULL OR length(numero) BETWEEN 1 AND 60),
  valor_total numeric(14,2) NOT NULL CHECK (valor_total > 0),
  inicio date NOT NULL,
  fim date,
  situacao public.situacao_contrato NOT NULL DEFAULT 'em_andamento',
  observacao text CHECK (observacao IS NULL OR length(observacao) <= 1000),
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id),
  CONSTRAINT contratos_vigencia CHECK (fim IS NULL OR fim >= inicio)
);
CREATE INDEX contratos_parceiro_idx ON public.contratos (parceiro_id);

CREATE TABLE public.contrato_custos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contrato_id uuid NOT NULL REFERENCES public.contratos(id),
  tipo public.tipo_custo_contrato NOT NULL,
  descricao text NOT NULL CHECK (length(trim(descricao)) BETWEEN 2 AND 160),
  valor_previsto numeric(14,2) NOT NULL CHECK (valor_previsto >= 0),
  rateio boolean NOT NULL DEFAULT false,
  ativo boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id)
);
CREATE INDEX contrato_custos_contrato_idx ON public.contrato_custos (contrato_id);

ALTER TABLE public.titulos
  ADD COLUMN contrato_id uuid REFERENCES public.contratos(id),
  ADD COLUMN contrato_custo_id uuid REFERENCES public.contrato_custos(id),
  ADD COLUMN valor_planejado numeric(14,2) CHECK (valor_planejado IS NULL OR valor_planejado > 0),
  ADD COLUMN vencimento_planejado date,
  ADD CONSTRAINT titulos_custo_com_contrato CHECK (contrato_custo_id IS NULL OR contrato_id IS NOT NULL);
CREATE INDEX titulos_contrato_idx ON public.titulos (contrato_id) WHERE contrato_id IS NOT NULL;

-- A rubrica escolhida tem de ser do mesmo contrato da conta.
CREATE OR REPLACE FUNCTION public.titulos_contrato_valido()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.contrato_custo_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.contrato_custos
    WHERE id = NEW.contrato_custo_id AND contrato_id = NEW.contrato_id
  ) THEN
    RAISE EXCEPTION 'A rubrica de custo não pertence a este contrato.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER titulos_1_contrato BEFORE INSERT OR UPDATE ON public.titulos
  FOR EACH ROW EXECUTE FUNCTION public.titulos_contrato_valido();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['contratos', 'contrato_custos']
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
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.%I TO app_runtime', t);
    EXECUTE format('CREATE POLICY "%1$s: leitura" ON public.%1$I FOR SELECT TO app_runtime
                    USING ((SELECT public.pode_ler_financeiro()))', t);
    EXECUTE format('CREATE POLICY "%1$s: financeiro inclui" ON public.%1$I FOR INSERT TO app_runtime
                    WITH CHECK ((SELECT public.tem_perfil(''financeiro'')))', t);
    EXECUTE format('CREATE POLICY "%1$s: financeiro altera" ON public.%1$I FOR UPDATE TO app_runtime
                    USING ((SELECT public.tem_perfil(''financeiro'')))
                    WITH CHECK ((SELECT public.tem_perfil(''financeiro'')))', t);
  END LOOP;
END $$;

-- Anexo do contrato (PDF no SharePoint).
ALTER TABLE public.anexos DROP CONSTRAINT anexos_entidade_check;
ALTER TABLE public.anexos ADD CONSTRAINT anexos_entidade_check CHECK (entidade IN (
  'titulo', 'baixa', 'transferencia', 'extrato', 'lancamento', 'parceiro',
  'fechamento', 'exportacao', 'caixa_entrada', 'teste_integracao', 'contrato'));
