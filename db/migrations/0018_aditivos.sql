-- ============================================================
-- 0018 — Aditivos de contrato
--
-- * contrato_aditivos: 1º, 2º... aditivo do contrato, com descrição, situação
--   (em negociação / assinado), data de assinatura e nova data de fim da vigência.
--   Só passa a valer (valor, prazo, itens) quando é ASSINADO; depois de assinado não muda mais.
-- * contrato_itens.aditivo_id: item acrescentado por um aditivo (nulo = contrato original).
-- * contrato_aditivo_ajustes: mudança de valor e/ou prazo de um item que já existia. Ao assinar,
--   o sistema aplica e guarda o valor/prazo anterior (histórico).
-- * Anexo do aditivo (PDF no SharePoint): entidade 'aditivo'.
-- ============================================================

CREATE TYPE public.situacao_aditivo AS ENUM ('em_negociacao', 'assinado');

CREATE TABLE public.contrato_aditivos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contrato_id uuid NOT NULL REFERENCES public.contratos(id),
  numero integer NOT NULL CHECK (numero > 0),
  descricao text NOT NULL CHECK (length(trim(descricao)) BETWEEN 2 AND 500),
  situacao public.situacao_aditivo NOT NULL DEFAULT 'em_negociacao',
  data_assinatura date,
  novo_fim date,
  fim_anterior date,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id),
  CONSTRAINT contrato_aditivos_numero_unico UNIQUE (contrato_id, numero),
  CONSTRAINT contrato_aditivos_assinado_com_data CHECK (situacao <> 'assinado' OR data_assinatura IS NOT NULL)
);

-- Aditivo assinado é definitivo.
CREATE OR REPLACE FUNCTION public.aditivo_assinado_imutavel()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.situacao = 'assinado' AND (
    NEW.situacao IS DISTINCT FROM OLD.situacao OR NEW.numero IS DISTINCT FROM OLD.numero
    OR NEW.descricao IS DISTINCT FROM OLD.descricao OR NEW.data_assinatura IS DISTINCT FROM OLD.data_assinatura
    OR NEW.novo_fim IS DISTINCT FROM OLD.novo_fim OR NEW.contrato_id IS DISTINCT FROM OLD.contrato_id
  ) THEN
    RAISE EXCEPTION 'Aditivo assinado não pode mais ser alterado.' USING ERRCODE = 'EMB13';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contrato_aditivos_1_imutavel BEFORE UPDATE ON public.contrato_aditivos
  FOR EACH ROW EXECUTE FUNCTION public.aditivo_assinado_imutavel();

ALTER TABLE public.contrato_itens
  ADD COLUMN aditivo_id uuid REFERENCES public.contrato_aditivos(id);
CREATE INDEX contrato_itens_aditivo_idx ON public.contrato_itens (aditivo_id) WHERE aditivo_id IS NOT NULL;

CREATE TABLE public.contrato_aditivo_ajustes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aditivo_id uuid NOT NULL REFERENCES public.contrato_aditivos(id),
  item_id uuid NOT NULL REFERENCES public.contrato_itens(id),
  valor_novo numeric(14,2) CHECK (valor_novo IS NULL OR valor_novo > 0),
  prazo_novo date,
  valor_anterior numeric(14,2),
  prazo_anterior date,
  ativo boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id),
  CONSTRAINT contrato_aditivo_ajustes_muda_algo CHECK (valor_novo IS NOT NULL OR prazo_novo IS NOT NULL)
);
CREATE INDEX contrato_aditivo_ajustes_aditivo_idx ON public.contrato_aditivo_ajustes (aditivo_id);

-- O item do ajuste e o item acrescentado têm de ser do mesmo contrato do aditivo.
CREATE OR REPLACE FUNCTION public.aditivo_mesmo_contrato()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c_aditivo uuid; c_item uuid;
BEGIN
  IF TG_TABLE_NAME = 'contrato_aditivo_ajustes' THEN
    SELECT contrato_id INTO c_aditivo FROM public.contrato_aditivos WHERE id = NEW.aditivo_id;
    SELECT contrato_id INTO c_item FROM public.contrato_itens WHERE id = NEW.item_id;
    IF c_aditivo IS DISTINCT FROM c_item THEN
      RAISE EXCEPTION 'O item do ajuste não pertence ao contrato do aditivo.' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.aditivo_id IS NOT NULL THEN
    SELECT contrato_id INTO c_aditivo FROM public.contrato_aditivos WHERE id = NEW.aditivo_id;
    IF c_aditivo IS DISTINCT FROM NEW.contrato_id THEN
      RAISE EXCEPTION 'O aditivo do item não pertence a este contrato.' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contrato_aditivo_ajustes_1_contrato BEFORE INSERT OR UPDATE ON public.contrato_aditivo_ajustes
  FOR EACH ROW EXECUTE FUNCTION public.aditivo_mesmo_contrato();
CREATE TRIGGER contrato_itens_2_aditivo BEFORE INSERT OR UPDATE ON public.contrato_itens
  FOR EACH ROW EXECUTE FUNCTION public.aditivo_mesmo_contrato();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['contrato_aditivos', 'contrato_aditivo_ajustes']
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

ALTER TABLE public.anexos DROP CONSTRAINT anexos_entidade_check;
ALTER TABLE public.anexos ADD CONSTRAINT anexos_entidade_check CHECK (entidade IN (
  'titulo', 'baixa', 'transferencia', 'extrato', 'lancamento', 'parceiro',
  'fechamento', 'exportacao', 'caixa_entrada', 'teste_integracao', 'contrato', 'aditivo'));
