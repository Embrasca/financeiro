-- ============================================================
-- 0022 — Recebimentos: parcial, retenções, comprovante opcional e estorno
--
-- Vale para contas a RECEBER. Contas a pagar continuam como antes
-- (pagamento total, comprovante obrigatório, sem estorno).
--
-- * Uma conta a receber pode ter VÁRIAS baixas (recebimentos parciais). Ela só vira
--   "paga" quando o que foi recebido (valor principal, já sem estornos) cobre o valor líquido.
-- * Baixa ganha `retencoes` (imposto retido pelo cliente: quita a conta, mas não entra
--   dinheiro) e `valor_caixa` (o que realmente entrou: principal + juros + multa
--   − desconto − retenções). `valor_total` segue como o total quitado.
-- * Comprovante é opcional no recebimento.
-- * Estorno: tabela própria (a baixa continua imutável). A baixa estornada deixa de contar;
--   a conta volta a "prevista" se o recebido ficou abaixo do líquido.
-- * View `baixas_ativas` = baixas sem estorno (use-a nas somas).
-- ============================================================

ALTER TABLE public.baixas DROP CONSTRAINT baixas_titulo_id_key;
CREATE INDEX baixas_titulo_idx ON public.baixas (titulo_id);
ALTER TABLE public.baixas ALTER COLUMN comprovante_anexo_id DROP NOT NULL;
ALTER TABLE public.baixas ADD COLUMN retencoes numeric(14,2) NOT NULL DEFAULT 0 CHECK (retencoes >= 0);
ALTER TABLE public.baixas ADD CONSTRAINT baixas_retencoes_ate_principal CHECK (retencoes <= valor_principal);
ALTER TABLE public.baixas ADD COLUMN valor_caixa numeric(14,2)
  GENERATED ALWAYS AS (valor_principal + juros + multa - desconto - retencoes) STORED;
ALTER TABLE public.baixas ADD CONSTRAINT baixas_caixa_nao_negativo CHECK (valor_caixa >= 0);

-- ------------------------------------------------------------
-- Estornos
-- ------------------------------------------------------------
CREATE TABLE public.baixa_estornos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  baixa_id uuid NOT NULL UNIQUE REFERENCES public.baixas(id),
  motivo text NOT NULL CHECK (length(trim(motivo)) BETWEEN 5 AND 300),
  data_efetiva date NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id)
);

CREATE VIEW public.baixas_ativas WITH (security_invoker = true) AS
  SELECT b.* FROM public.baixas b
  WHERE NOT EXISTS (SELECT 1 FROM public.baixa_estornos e WHERE e.baixa_id = b.id);
GRANT SELECT ON public.baixas_ativas TO app_runtime, app_backup;

-- Quanto da conta já foi quitado (valor principal das baixas sem estorno).
CREATE OR REPLACE FUNCTION public.titulo_recebido(p_titulo uuid)
RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT coalesce(sum(valor_principal), 0) FROM public.baixas_ativas WHERE titulo_id = p_titulo
$$;
GRANT EXECUTE ON FUNCTION public.titulo_recebido(uuid) TO app_runtime;

-- ------------------------------------------------------------
-- Validação da baixa (substitui a da 0014)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.baixas_validar()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t public.titulos%ROWTYPE; v_saldo numeric;
BEGIN
  SELECT * INTO t FROM public.titulos WHERE id = NEW.titulo_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conta não encontrada.' USING ERRCODE = 'EMB15';
  END IF;
  -- Trava a conta: dois recebimentos ao mesmo tempo não passam do saldo.
  PERFORM 1 FROM public.titulos WHERE id = NEW.titulo_id FOR UPDATE;
  IF t.situacao <> 'prevista' THEN
    RAISE EXCEPTION 'Esta conta já está % e não aceita novo pagamento.', t.situacao USING ERRCODE = 'EMB15';
  END IF;
  IF t.valor_a_definir THEN
    RAISE EXCEPTION 'Defina o valor da conta antes de registrar o pagamento.' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.contas_bancarias WHERE id = NEW.conta_bancaria_id AND ativa) THEN
    RAISE EXCEPTION 'Conta bancária inativa ou inexistente.' USING ERRCODE = '23514';
  END IF;

  IF t.natureza = 'pagar' THEN
    IF NEW.valor_principal <> t.valor_liquido THEN
      RAISE EXCEPTION 'O valor principal deve ser igual ao valor líquido da conta (%).', t.valor_liquido
        USING ERRCODE = '23514';
    END IF;
    IF NEW.retencoes <> 0 THEN
      RAISE EXCEPTION 'Retenção não se aplica a contas a pagar.' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.anexos
      WHERE id = NEW.comprovante_anexo_id AND ativo AND entidade = 'baixa' AND entidade_id = NEW.id
    ) THEN
      RAISE EXCEPTION 'Comprovante obrigatório: envie o arquivo do pagamento.' USING ERRCODE = 'EMB10';
    END IF;
  ELSE
    v_saldo := t.valor_liquido - public.titulo_recebido(t.id);
    IF NEW.valor_principal > v_saldo THEN
      RAISE EXCEPTION 'O valor recebido (%) é maior que o saldo da conta (%).', NEW.valor_principal, v_saldo
        USING ERRCODE = '23514';
    END IF;
    IF NEW.comprovante_anexo_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.anexos
      WHERE id = NEW.comprovante_anexo_id AND ativo AND entidade = 'baixa' AND entidade_id = NEW.id
    ) THEN
      RAISE EXCEPTION 'Comprovante inválido: envie o arquivo de novo.' USING ERRCODE = 'EMB10';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- A conta vira "paga" quando o quitado cobre o líquido.
CREATE OR REPLACE FUNCTION public.baixas_marcar_paga()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE public.titulos SET situacao = 'paga'
   WHERE id = NEW.titulo_id AND public.titulo_recebido(NEW.titulo_id) >= valor_liquido;
  RETURN NULL;
END $$;

-- ------------------------------------------------------------
-- Regras de situação do título (substitui a da 0014)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.titulos_protegidos()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_livre text[] := ARRAY['situacao', 'valor_liquido', 'atualizado_em', 'atualizado_por'];
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.situacao <> 'prevista' THEN
      RAISE EXCEPTION 'Um título nasce como prevista.' USING ERRCODE = 'EMB15';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.situacao = 'paga' THEN
    -- A única mudança possível: voltar a "prevista" por estorno de recebimento.
    IF NEW.situacao = 'prevista' AND OLD.natureza = 'receber'
       AND public.titulo_recebido(NEW.id) < OLD.valor_liquido
       AND (to_jsonb(NEW) - v_livre) = (to_jsonb(OLD) - v_livre) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Título % não pode mais ser alterado.', OLD.situacao USING ERRCODE = 'EMB15';
  END IF;
  IF OLD.situacao <> 'prevista' THEN
    RAISE EXCEPTION 'Título % não pode mais ser alterado.', OLD.situacao USING ERRCODE = 'EMB15';
  END IF;

  IF NEW.situacao = 'paga'
     AND NOT (EXISTS (SELECT 1 FROM public.baixas WHERE titulo_id = NEW.id)
              AND public.titulo_recebido(NEW.id) >= (NEW.valor_bruto - NEW.valor_retencoes)) THEN
    RAISE EXCEPTION 'Só o pagamento (baixa) marca o título como pago.' USING ERRCODE = 'EMB15';
  END IF;
  IF NEW.natureza <> OLD.natureza THEN
    RAISE EXCEPTION 'A natureza do título não pode mudar.' USING ERRCODE = 'EMB15';
  END IF;
  IF NEW.situacao = 'prevista' AND (NEW.valor_bruto - NEW.valor_retencoes) < public.titulo_recebido(NEW.id) THEN
    RAISE EXCEPTION 'O valor da conta não pode ficar menor que o já recebido.' USING ERRCODE = 'EMB15';
  END IF;
  RETURN NEW;
END $$;

-- ------------------------------------------------------------
-- Gatilhos do estorno
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.baixa_estornos_preparar()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE b public.baixas%ROWTYPE; t public.titulos%ROWTYPE;
BEGIN
  SELECT * INTO b FROM public.baixas WHERE id = NEW.baixa_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Recebimento não encontrado.' USING ERRCODE = 'EMB14';
  END IF;
  SELECT * INTO t FROM public.titulos WHERE id = b.titulo_id;
  PERFORM 1 FROM public.titulos WHERE id = b.titulo_id FOR UPDATE;
  IF t.natureza <> 'receber' THEN
    RAISE EXCEPTION 'Só recebimentos (contas a receber) podem ser estornados.' USING ERRCODE = 'EMB14';
  END IF;
  NEW.data_efetiva := b.data_efetiva;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.baixa_estornos_reabrir()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE public.titulos SET situacao = 'prevista'
   WHERE id = (SELECT titulo_id FROM public.baixas WHERE id = NEW.baixa_id) AND situacao = 'paga';
  RETURN NULL;
END $$;

CREATE TRIGGER baixa_estornos_0_preparar BEFORE INSERT ON public.baixa_estornos
  FOR EACH ROW EXECUTE FUNCTION public.baixa_estornos_preparar();
CREATE TRIGGER baixa_estornos_carimbar BEFORE INSERT OR UPDATE ON public.baixa_estornos
  FOR EACH ROW EXECUTE FUNCTION public.carimbar();
CREATE TRIGGER baixa_estornos_periodo_aberto BEFORE INSERT ON public.baixa_estornos
  FOR EACH ROW EXECUTE FUNCTION public.exigir_periodo_aberto('data_efetiva');
CREATE TRIGGER baixa_estornos_sem_alteracao BEFORE UPDATE ON public.baixa_estornos
  FOR EACH ROW EXECUTE FUNCTION public.proibir_exclusao();
CREATE TRIGGER baixa_estornos_sem_exclusao BEFORE DELETE ON public.baixa_estornos
  FOR EACH ROW EXECUTE FUNCTION public.proibir_exclusao();
CREATE TRIGGER baixa_estornos_sem_truncate BEFORE TRUNCATE ON public.baixa_estornos
  FOR EACH STATEMENT EXECUTE FUNCTION public.proibir_exclusao();
CREATE TRIGGER baixa_estornos_auditar AFTER INSERT ON public.baixa_estornos
  FOR EACH ROW EXECUTE FUNCTION public.auditar();
CREATE TRIGGER baixa_estornos_reabrir AFTER INSERT ON public.baixa_estornos
  FOR EACH ROW EXECUTE FUNCTION public.baixa_estornos_reabrir();

ALTER TABLE public.baixa_estornos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.baixa_estornos FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.baixa_estornos FROM PUBLIC;
GRANT SELECT ON public.baixa_estornos TO app_backup;
GRANT SELECT, INSERT ON public.baixa_estornos TO app_runtime;
CREATE POLICY "baixa_estornos: leitura" ON public.baixa_estornos FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro()));
CREATE POLICY "baixa_estornos: financeiro inclui" ON public.baixa_estornos FOR INSERT TO app_runtime
  WITH CHECK ((SELECT public.tem_perfil('financeiro')));
