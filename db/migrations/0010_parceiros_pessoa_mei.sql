-- ============================================================
-- 0010 — Parceiros: marca MEI e cadastro incompleto (sem documento)
--
-- * mei: pessoa com CNPJ (microempreendedor individual). Continua sendo
--   "juridica" para o documento; a tela a trata como "pessoa" nos filtros.
-- * cpf_cnpj e tipo_pessoa passam a ser opcionais, mas sempre juntos: o
--   cadastro nasce incompleto na importação da planilha e a pessoa
--   completa depois. Documento informado continua válido e único.
-- ============================================================

ALTER TABLE public.parceiros ADD COLUMN mei boolean NOT NULL DEFAULT false;

ALTER TABLE public.parceiros ALTER COLUMN cpf_cnpj DROP NOT NULL;
ALTER TABLE public.parceiros ALTER COLUMN tipo_pessoa DROP NOT NULL;

-- A regra de documento válido passa a aceitar "sem documento" (NULL).
ALTER TABLE public.parceiros DROP CONSTRAINT parceiros_documento_valido;
ALTER TABLE public.parceiros
  ADD CONSTRAINT parceiros_documento_valido CHECK (
    cpf_cnpj IS NULL OR (
      cpf_cnpj ~ '^[0-9A-Z]+$' AND public.documento_valido(cpf_cnpj)
      AND ((tipo_pessoa = 'fisica' AND length(cpf_cnpj) = 11)
        OR (tipo_pessoa = 'juridica' AND length(cpf_cnpj) = 14))
    )
  );

ALTER TABLE public.parceiros
  ADD CONSTRAINT parceiros_documento_e_tipo_juntos
  CHECK ((cpf_cnpj IS NULL) = (tipo_pessoa IS NULL));

ALTER TABLE public.parceiros
  ADD CONSTRAINT parceiros_mei_e_juridica
  CHECK (NOT mei OR (tipo_pessoa = 'juridica') IS TRUE);
