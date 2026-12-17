-- ============================================================
-- 0011 — Títulos (contas a pagar e a receber) — primeira parte
--
-- * Um título é uma conta: quem, o quê, categoria, competência, vencimento e valor.
-- * Situação gravada: prevista | paga | cancelada. "Vencida" não é gravada:
--   é uma prevista cujo vencimento já passou (calculado na leitura).
-- * Vencimento obrigatório; valor pode ficar "a definir" (valor 0 + marca),
--   para completar depois (pedido do responsável, 17/12/2026).
-- * Categoria SEM conta contábil é aceita no título (a conta só é exigida quando
--   o lançamento contábil for gerado). Diferença deliberada de D44 (DECISOES D45).
-- * Só o pagamento (baixa, próxima migration) marca "paga". Paga ou cancelada
--   não muda mais. Cancelar exige motivo.
-- * Competência fechada recusa inclusão e alteração (EMB02).
--
-- Novo código de erro: EMB15 título não pode ser alterado nesta situação.
-- ============================================================

CREATE TYPE public.natureza_titulo AS ENUM ('pagar', 'receber');
CREATE TYPE public.situacao_titulo AS ENUM ('prevista', 'paga', 'cancelada');

CREATE TABLE public.titulos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  natureza public.natureza_titulo NOT NULL,
  parceiro_id uuid NOT NULL REFERENCES public.parceiros(id),
  descricao text NOT NULL CHECK (length(trim(descricao)) BETWEEN 2 AND 200),
  numero_documento text CHECK (numero_documento IS NULL OR length(numero_documento) BETWEEN 1 AND 60),
  categoria_id uuid NOT NULL REFERENCES public.categorias(id),
  centro_custo_id uuid REFERENCES public.centros_custo(id),
  competencia date NOT NULL CHECK (extract(day FROM competencia) = 1),
  vencimento date NOT NULL,
  valor_bruto numeric(14,2) NOT NULL CHECK (valor_bruto >= 0),
  valor_retencoes numeric(14,2) NOT NULL DEFAULT 0 CHECK (valor_retencoes >= 0),
  valor_liquido numeric(14,2) GENERATED ALWAYS AS (valor_bruto - valor_retencoes) STORED,
  valor_a_definir boolean NOT NULL DEFAULT false,
  situacao public.situacao_titulo NOT NULL DEFAULT 'prevista',
  motivo_cancelamento text,
  origem text NOT NULL DEFAULT 'manual'
    CHECK (origem IN ('manual', 'importacao', 'recorrencia', 'contrato', 'caixa_entrada')),
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id),
  CONSTRAINT titulos_valor_a_definir CHECK (
    (valor_a_definir AND valor_bruto = 0) OR (NOT valor_a_definir AND valor_bruto > 0)
  ),
  CONSTRAINT titulos_retencoes_ate_bruto CHECK (valor_retencoes <= valor_bruto),
  CONSTRAINT titulos_cancelamento_com_motivo CHECK (
    (situacao = 'cancelada') = (length(trim(coalesce(motivo_cancelamento, ''))) >= 5)
  )
);
CREATE INDEX titulos_vencimento_idx ON public.titulos (natureza, situacao, vencimento);
CREATE INDEX titulos_competencia_idx ON public.titulos (competencia);
CREATE INDEX titulos_parceiro_idx ON public.titulos (parceiro_id);

-- Regras de mudança de situação.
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
  IF NEW.situacao = 'paga' THEN
    RAISE EXCEPTION 'Só o pagamento (baixa) marca o título como pago.' USING ERRCODE = 'EMB15';
  END IF;
  IF NEW.natureza <> OLD.natureza THEN
    RAISE EXCEPTION 'A natureza do título não pode mudar.' USING ERRCODE = 'EMB15';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER titulos_0_protegidos BEFORE INSERT OR UPDATE ON public.titulos
  FOR EACH ROW EXECUTE FUNCTION public.titulos_protegidos();
CREATE TRIGGER titulos_carimbar BEFORE INSERT OR UPDATE ON public.titulos
  FOR EACH ROW EXECUTE FUNCTION public.carimbar();
CREATE TRIGGER titulos_periodo_aberto BEFORE INSERT OR UPDATE ON public.titulos
  FOR EACH ROW EXECUTE FUNCTION public.exigir_periodo_aberto('competencia');
CREATE TRIGGER titulos_sem_exclusao BEFORE DELETE ON public.titulos
  FOR EACH ROW EXECUTE FUNCTION public.proibir_exclusao();
CREATE TRIGGER titulos_sem_truncate BEFORE TRUNCATE ON public.titulos
  FOR EACH STATEMENT EXECUTE FUNCTION public.proibir_exclusao();
CREATE TRIGGER titulos_auditar AFTER INSERT OR UPDATE ON public.titulos
  FOR EACH ROW EXECUTE FUNCTION public.auditar();

ALTER TABLE public.titulos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.titulos FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.titulos FROM PUBLIC;
GRANT SELECT ON public.titulos TO app_backup;

CREATE POLICY "titulos: leitura" ON public.titulos FOR SELECT TO app_runtime
  USING ((SELECT public.pode_ler_financeiro()));
CREATE POLICY "titulos: financeiro inclui" ON public.titulos FOR INSERT TO app_runtime
  WITH CHECK ((SELECT public.tem_perfil('financeiro')));
CREATE POLICY "titulos: financeiro altera" ON public.titulos FOR UPDATE TO app_runtime
  USING ((SELECT public.tem_perfil('financeiro'))) WITH CHECK ((SELECT public.tem_perfil('financeiro')));

GRANT SELECT, INSERT, UPDATE ON public.titulos TO app_runtime;
