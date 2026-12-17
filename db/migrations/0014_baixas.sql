-- ============================================================
-- 0014 — Baixas (pagamento de uma conta) e contas bancárias sem plano de contas
--
-- * contas_bancarias.conta_contabil_id passa a ser opcional ("pendente"), como em
--   categorias (0009/D44): a conta contábil é indicada depois pelo contador.
-- * Baixa = pagamento TOTAL de uma conta: data, conta bancária, valor principal
--   (igual ao líquido do título), juros, multa, desconto e COMPROVANTE obrigatório.
--   Uma baixa por título; a baixa é imutável (sem alteração nem exclusão).
-- * O título só vira "paga" se existir a baixa (trigger de títulos atualizada).
-- * Sem lançamento contábil por enquanto (virá com o plano de contas).
-- * Sem estorno de baixa nesta etapa: errou, fale com a TI (ver DECISOES D46).
--
-- O comprovante (anexo entidade 'baixa') precisa existir ANTES da baixa e
-- apontar para o id da própria baixa (o navegador gera o id e envia junto).
-- ============================================================

ALTER TABLE public.contas_bancarias ALTER COLUMN conta_contabil_id DROP NOT NULL;
DROP TRIGGER contas_bancarias_conta_utilizavel ON public.contas_bancarias;
CREATE TRIGGER contas_bancarias_conta_utilizavel BEFORE INSERT OR UPDATE ON public.contas_bancarias
  FOR EACH ROW EXECUTE FUNCTION public.exigir_conta_utilizavel('conta_contabil_id', 'opcional');

CREATE TABLE public.baixas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo_id uuid NOT NULL UNIQUE REFERENCES public.titulos(id),
  data_efetiva date NOT NULL,
  conta_bancaria_id uuid NOT NULL REFERENCES public.contas_bancarias(id),
  valor_principal numeric(14,2) NOT NULL CHECK (valor_principal > 0),
  juros numeric(14,2) NOT NULL DEFAULT 0 CHECK (juros >= 0),
  multa numeric(14,2) NOT NULL DEFAULT 0 CHECK (multa >= 0),
  desconto numeric(14,2) NOT NULL DEFAULT 0 CHECK (desconto >= 0),
  valor_total numeric(14,2) GENERATED ALWAYS AS (valor_principal + juros + multa - desconto) STORED,
  comprovante_anexo_id uuid NOT NULL REFERENCES public.anexos(id),
  observacao text CHECK (observacao IS NULL OR length(observacao) <= 300),
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id),
  CONSTRAINT baixas_desconto_ate_total CHECK (desconto <= valor_principal + juros + multa)
);
CREATE INDEX baixas_conta_idx ON public.baixas (conta_bancaria_id, data_efetiva);

CREATE OR REPLACE FUNCTION public.baixas_validar()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t public.titulos%ROWTYPE;
BEGIN
  SELECT * INTO t FROM public.titulos WHERE id = NEW.titulo_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conta não encontrada.' USING ERRCODE = 'EMB15';
  END IF;
  IF t.situacao <> 'prevista' THEN
    RAISE EXCEPTION 'Esta conta já está % e não pode ser paga de novo.', t.situacao USING ERRCODE = 'EMB15';
  END IF;
  IF t.valor_a_definir THEN
    RAISE EXCEPTION 'Defina o valor da conta antes de registrar o pagamento.' USING ERRCODE = '23514';
  END IF;
  IF NEW.valor_principal <> t.valor_liquido THEN
    RAISE EXCEPTION 'O valor principal deve ser igual ao valor líquido da conta (%).', t.valor_liquido
      USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.contas_bancarias WHERE id = NEW.conta_bancaria_id AND ativa) THEN
    RAISE EXCEPTION 'Conta bancária inativa ou inexistente.' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.anexos
    WHERE id = NEW.comprovante_anexo_id AND ativo
      AND entidade = 'baixa' AND entidade_id = NEW.id
  ) THEN
    RAISE EXCEPTION 'Comprovante obrigatório: envie o arquivo do pagamento.' USING ERRCODE = 'EMB10';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.baixas_marcar_paga()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE public.titulos SET situacao = 'paga' WHERE id = NEW.titulo_id;
  RETURN NULL;
END $$;

-- Paga só com baixa existente.
CREATE OR REPLACE FUNCTION public.titulos_protegidos()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.situacao <> 'prevista' THEN
      RAISE EXCEPTION 'Um título nasce como prevista.' USING ERRCODE = 'EMB15';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.situacao <> 'prevista' THEN
    RAISE EXCEPTION 'Título % não pode mais ser alterado.', OLD.situacao USING ERRCODE = 'EMB15';
  END IF;
  IF NEW.situacao = 'paga'
     AND NOT EXISTS (SELECT 1 FROM public.baixas WHERE titulo_id = NEW.id) THEN
    RAISE EXCEPTION 'Só o pagamento (baixa) marca o título como pago.' USING ERRCODE = 'EMB15';
  END IF;
  IF NEW.natureza <> OLD.natureza THEN
    RAISE EXCEPTION 'A natureza do título não pode mudar.' USING ERRCODE = 'EMB15';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER baixas_0_validar BEFORE INSERT ON public.baixas
  FOR EACH ROW EXECUTE FUNCTION public.baixas_validar();
CREATE TRIGGER baixas_carimbar BEFORE INSERT OR UPDATE ON public.baixas
  FOR EACH ROW EXECUTE FUNCTION public.carimbar();
CREATE TRIGGER baixas_periodo_aberto BEFORE INSERT OR UPDATE ON public.baixas
  FOR EACH ROW EXECUTE FUNCTION public.exigir_periodo_aberto('data_efetiva');
CREATE TRIGGER baixas_sem_exclusao BEFORE DELETE ON public.baixas
  FOR EACH ROW EXECUTE FUNCTION public.proibir_exclusao();
CREATE TRIGGER baixas_sem_truncate BEFORE TRUNCATE ON public.baixas
  FOR EACH STATEMENT EXECUTE FUNCTION public.proibir_exclusao();
CREATE TRIGGER baixas_auditar AFTER INSERT ON public.baixas
  FOR EACH ROW EXECUTE FUNCTION public.auditar();
CREATE TRIGGER baixas_marcar_paga AFTER INSERT ON public.baixas
  FOR EACH ROW EXECUTE FUNCTION public.baixas_marcar_paga();

ALTER TABLE public.baixas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.baixas FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.baixas FROM PUBLIC;
GRANT SELECT ON public.baixas TO app_backup;

CREATE POLICY "baixas: leitura" ON public.baixas FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro()));
CREATE POLICY "baixas: financeiro inclui" ON public.baixas FOR INSERT TO app_runtime
  WITH CHECK ((SELECT public.tem_perfil('financeiro')));

GRANT SELECT, INSERT ON public.baixas TO app_runtime;
