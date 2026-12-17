-- ============================================================
-- 0017 — Itens do contrato (subprodutos) + cadastro de empresa completo
--
-- * contrato_itens: cada subproduto do contrato, com valor e prazo. A situação NÃO é gravada:
--   é derivada da cobrança (medição) a que o item está ligado:
--     sem cobrança (ou cobrança cancelada) = não faturado · cobrança aberta = faturado · paga = pago.
-- * Medição = um título "receber" do contrato; os itens escolhidos apontam para ele (titulo_id).
-- * parceiros: endereço, site, segmento, porte, inscrições, observações e logo (como no CRM).
-- * parceiro_contatos: pessoas/decisores da empresa, com marca de contato financeiro.
-- ============================================================

CREATE TABLE public.contrato_itens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contrato_id uuid NOT NULL REFERENCES public.contratos(id),
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 2 AND 160),
  descricao text CHECK (descricao IS NULL OR length(descricao) <= 500),
  valor numeric(14,2) NOT NULL CHECK (valor > 0),
  prazo date,
  titulo_id uuid REFERENCES public.titulos(id),
  ativo boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id)
);
CREATE INDEX contrato_itens_contrato_idx ON public.contrato_itens (contrato_id);
CREATE INDEX contrato_itens_titulo_idx ON public.contrato_itens (titulo_id) WHERE titulo_id IS NOT NULL;

-- A cobrança do item tem de ser uma conta a RECEBER do mesmo contrato.
CREATE OR REPLACE FUNCTION public.contrato_itens_titulo_valido()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.titulo_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.titulos
    WHERE id = NEW.titulo_id AND contrato_id = NEW.contrato_id AND natureza = 'receber'
  ) THEN
    RAISE EXCEPTION 'A cobrança do item deve ser uma conta a receber deste contrato.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contrato_itens_1_titulo BEFORE INSERT OR UPDATE ON public.contrato_itens
  FOR EACH ROW EXECUTE FUNCTION public.contrato_itens_titulo_valido();

ALTER TABLE public.parceiros
  ADD COLUMN cep text CHECK (cep IS NULL OR cep ~ '^[0-9]{8}$'),
  ADD COLUMN logradouro text CHECK (logradouro IS NULL OR length(logradouro) <= 200),
  ADD COLUMN numero_endereco text CHECK (numero_endereco IS NULL OR length(numero_endereco) <= 20),
  ADD COLUMN complemento text CHECK (complemento IS NULL OR length(complemento) <= 100),
  ADD COLUMN bairro text CHECK (bairro IS NULL OR length(bairro) <= 100),
  ADD COLUMN cidade text CHECK (cidade IS NULL OR length(cidade) <= 100),
  ADD COLUMN uf text CHECK (uf IS NULL OR uf ~ '^[A-Z]{2}$'),
  ADD COLUMN site text CHECK (site IS NULL OR length(site) <= 200),
  ADD COLUMN segmento text CHECK (segmento IS NULL OR length(segmento) <= 100),
  ADD COLUMN porte text CHECK (porte IS NULL OR length(porte) <= 40),
  ADD COLUMN inscricao_estadual text CHECK (inscricao_estadual IS NULL OR length(inscricao_estadual) <= 30),
  ADD COLUMN inscricao_municipal text CHECK (inscricao_municipal IS NULL OR length(inscricao_municipal) <= 30),
  ADD COLUMN observacoes text CHECK (observacoes IS NULL OR length(observacoes) <= 2000),
  ADD COLUMN logo_anexo_id uuid REFERENCES public.anexos(id);

CREATE TABLE public.parceiro_contatos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parceiro_id uuid NOT NULL REFERENCES public.parceiros(id),
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 2 AND 160),
  cargo text CHECK (cargo IS NULL OR length(cargo) <= 100),
  email text CHECK (email IS NULL OR length(email) <= 200),
  telefone text CHECK (telefone IS NULL OR length(telefone) <= 30),
  financeiro boolean NOT NULL DEFAULT false,
  ativo boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id)
);
CREATE INDEX parceiro_contatos_parceiro_idx ON public.parceiro_contatos (parceiro_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['contrato_itens', 'parceiro_contatos']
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
