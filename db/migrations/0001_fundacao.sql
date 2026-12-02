-- ============================================================
-- 0001 — Fundação: papéis, tipos e funções genéricas
-- Executada pelo dono (app_owner). Senhas de login NUNCA ficam aqui:
-- ver docs/OPERACAO.md ("Papéis do banco").
-- ============================================================

-- ------------------------------------------------------------
-- PAPÉIS
--   app_runtime : usado pela aplicação; sem BYPASSRLS, sem DELETE
--   app_backup  : somente leitura + BYPASSRLS, usado apenas pelo pg_dump
-- ------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    CREATE ROLE app_runtime NOLOGIN NOCREATEROLE NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_backup') THEN
    CREATE ROLE app_backup NOLOGIN NOCREATEROLE BYPASSRLS;
  END IF;
END $$;

-- Garantia explícita (caso os papéis já existissem com outros atributos).
ALTER ROLE app_runtime NOBYPASSRLS NOCREATEROLE;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO app_runtime, app_backup;

-- ------------------------------------------------------------
-- TIPOS
-- ------------------------------------------------------------
CREATE TYPE public.perfil AS ENUM ('financeiro', 'aprovador', 'contador', 'ti', 'sistema');
CREATE TYPE public.natureza_conta AS ENUM ('D', 'C');
CREATE TYPE public.tipo_conta_contabil AS ENUM ('analitica', 'sintetica');
CREATE TYPE public.tipo_categoria AS ENUM ('receita', 'despesa', 'imposto', 'transferencia', 'investimento');
CREATE TYPE public.tipo_pessoa AS ENUM ('fisica', 'juridica');
CREATE TYPE public.papel_parceiro AS ENUM ('cliente', 'fornecedor', 'ambos');
CREATE TYPE public.tipo_pix AS ENUM ('cpf', 'cnpj', 'email', 'telefone', 'aleatoria');
CREATE TYPE public.tipo_conta_bancaria AS ENUM ('corrente', 'aplicacao', 'caixa');
CREATE TYPE public.situacao_periodo AS ENUM ('aberto', 'em_fechamento', 'fechado');

-- ------------------------------------------------------------
-- CÓDIGOS DE ERRO DE NEGÓCIO (SQLSTATE), traduzidos pelo servidor:
--   EMB01 exclusão proibida            EMB07 transição de período inválida
--   EMB02 período fechado              EMB08 auditoria imutável
--   EMB03 lançamento desbalanceado     EMB09 CPF/CNPJ inválido
--   EMB04 conta não analítica/inativa  EMB10 comprovante obrigatório
--   EMB05 categoria sem conta          EMB11 aprovação exigida
--   EMB06 segregação de funções        EMB12 perfil sem permissão para a ação
-- ------------------------------------------------------------

-- ------------------------------------------------------------
-- TRIGGER GENÉRICO: proíbe exclusão (correção é estorno/cancelamento)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.proibir_exclusao()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Exclusão proibida em %: use estorno ou cancelamento com motivo.', TG_TABLE_NAME
    USING ERRCODE = 'EMB01';
END $$;

-- ------------------------------------------------------------
-- VALIDAÇÃO DE CPF / CNPJ (inclui CNPJ alfanumérico, vigente desde jul/2026)
-- Recebe o documento já normalizado (só [0-9A-Z]).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.documento_valido(doc text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  i int; soma int; resto int; dv1 int; dv2 int;
  pesos1 int[] := ARRAY[5,4,3,2,9,8,7,6,5,4,3,2];
  pesos2 int[] := ARRAY[6,5,4,3,2,9,8,7,6,5,4,3,2];
BEGIN
  IF doc IS NULL THEN RETURN false; END IF;

  IF length(doc) = 11 THEN
    IF doc !~ '^[0-9]{11}$' OR doc ~ '^(.)\1{10}$' THEN RETURN false; END IF;
    soma := 0;
    FOR i IN 1..9 LOOP soma := soma + substr(doc, i, 1)::int * (11 - i); END LOOP;
    resto := (soma * 10) % 11; IF resto = 10 THEN resto := 0; END IF;
    IF resto <> substr(doc, 10, 1)::int THEN RETURN false; END IF;
    soma := 0;
    FOR i IN 1..10 LOOP soma := soma + substr(doc, i, 1)::int * (12 - i); END LOOP;
    resto := (soma * 10) % 11; IF resto = 10 THEN resto := 0; END IF;
    RETURN resto = substr(doc, 11, 1)::int;
  END IF;

  IF length(doc) = 14 THEN
    IF doc !~ '^[0-9A-Z]{12}[0-9]{2}$' OR doc ~ '^(.)\1{13}$' THEN RETURN false; END IF;
    soma := 0;
    FOR i IN 1..12 LOOP soma := soma + (ascii(substr(doc, i, 1)) - 48) * pesos1[i]; END LOOP;
    resto := soma % 11; dv1 := CASE WHEN resto < 2 THEN 0 ELSE 11 - resto END;
    IF dv1 <> substr(doc, 13, 1)::int THEN RETURN false; END IF;
    soma := 0;
    FOR i IN 1..13 LOOP soma := soma + (ascii(substr(doc, i, 1)) - 48) * pesos2[i]; END LOOP;
    resto := soma % 11; dv2 := CASE WHEN resto < 2 THEN 0 ELSE 11 - resto END;
    RETURN dv2 = substr(doc, 14, 1)::int;
  END IF;

  RETURN false;
END $$;
