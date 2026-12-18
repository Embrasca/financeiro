-- ============================================================
-- 0024 — Planejamento: planos (reserva, compras, projetos) e carteira de aplicações
--
-- * Plano: o que a empresa quer ter/comprar, quanto custa, até quando e de onde vem o dinheiro
--   (fontes: caixa atual, resgate de aplicação, receita prevista, financiamento, outro).
--   Falta = valor alvo − soma das fontes ativas (calculado na tela). Fonte não é apagada: desativa.
-- * Aplicação (CDB, LCI/LCA, Tesouro, fundo, conta remunerada, outro): só os movimentos contam.
--   Movimento: aporte, resgate ou "saldo" (valor atual informado do extrato). Movimento nunca
--   é alterado nem apagado (erro = novo movimento que corrige).
--   Investido = aportes − resgates. Valor atual = último saldo informado + aportes − resgates
--   posteriores a ele (sem saldo informado, = investido). Rendimento = valor atual − investido.
-- * Acesso: Financeiro e Aprovador (ler e alterar). Os demais perfis não enxergam.
-- ============================================================

CREATE OR REPLACE FUNCTION public.pode_planejar()
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT public.tem_algum_perfil(ARRAY['financeiro','aprovador'])
$$;
GRANT EXECUTE ON FUNCTION public.pode_planejar() TO app_runtime;

-- ---------------- Planos ----------------
CREATE TABLE public.planos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 2 AND 120),
  tipo text NOT NULL CHECK (tipo IN ('reserva', 'compra', 'projeto', 'outro')),
  valor_alvo numeric(14,2) NOT NULL CHECK (valor_alvo > 0),
  data_alvo date NOT NULL,
  prioridade text NOT NULL DEFAULT 'media' CHECK (prioridade IN ('alta', 'media', 'baixa')),
  situacao text NOT NULL DEFAULT 'planejado'
    CHECK (situacao IN ('planejado', 'em_andamento', 'concluido', 'cancelado')),
  observacao text CHECK (observacao IS NULL OR length(observacao) <= 500),
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id)
);

CREATE TABLE public.aplicacoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 2 AND 120),
  tipo text NOT NULL CHECK (tipo IN ('renda_fixa', 'fundo', 'conta_remunerada', 'outro')),
  instituicao text CHECK (instituicao IS NULL OR length(instituicao) <= 120),
  vencimento date,
  ativa boolean NOT NULL DEFAULT true,
  observacao text CHECK (observacao IS NULL OR length(observacao) <= 500),
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id)
);

CREATE TABLE public.plano_fontes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plano_id uuid NOT NULL REFERENCES public.planos(id),
  origem text NOT NULL CHECK (origem IN ('caixa', 'aplicacao', 'receita_prevista', 'financiamento', 'outro')),
  descricao text NOT NULL CHECK (length(trim(descricao)) BETWEEN 2 AND 200),
  valor numeric(14,2) NOT NULL CHECK (valor > 0),
  data_prevista date,
  aplicacao_id uuid REFERENCES public.aplicacoes(id),
  ativa boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id),
  CONSTRAINT fonte_aplicacao CHECK (aplicacao_id IS NULL OR origem = 'aplicacao')
);
CREATE INDEX plano_fontes_plano_idx ON public.plano_fontes (plano_id);

CREATE TABLE public.aplicacao_movimentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aplicacao_id uuid NOT NULL REFERENCES public.aplicacoes(id),
  data date NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('aporte', 'resgate', 'saldo')),
  valor numeric(14,2) NOT NULL CHECK (valor >= 0),
  observacao text CHECK (observacao IS NULL OR length(observacao) <= 300),
  criado_em timestamptz NOT NULL DEFAULT now(),
  criado_por uuid REFERENCES public.usuarios(id),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.usuarios(id),
  CONSTRAINT movimento_valor CHECK (tipo = 'saldo' OR valor > 0)
);
CREATE INDEX aplicacao_movimentos_idx ON public.aplicacao_movimentos (aplicacao_id, data);

-- Resumo por aplicação (aplicado, valor atual e rendimento).
CREATE VIEW public.aplicacoes_resumo WITH (security_invoker = true) AS
SELECT a.id,
       inv.investido,
       CASE WHEN s.data IS NULL THEN inv.investido
            ELSE s.valor + coalesce(dep.aportes, 0) - coalesce(dep.resgates, 0) END AS valor_atual,
       s.data AS saldo_em
FROM public.aplicacoes a
CROSS JOIN LATERAL (
  SELECT coalesce(sum(CASE WHEN tipo = 'aporte' THEN valor WHEN tipo = 'resgate' THEN -valor ELSE 0 END), 0) AS investido
  FROM public.aplicacao_movimentos m WHERE m.aplicacao_id = a.id) inv
LEFT JOIN LATERAL (
  SELECT m.data, m.valor FROM public.aplicacao_movimentos m
  WHERE m.aplicacao_id = a.id AND m.tipo = 'saldo' ORDER BY m.data DESC, m.criado_em DESC LIMIT 1) s ON true
LEFT JOIN LATERAL (
  SELECT sum(CASE WHEN m.tipo = 'aporte' THEN m.valor ELSE 0 END) AS aportes,
         sum(CASE WHEN m.tipo = 'resgate' THEN m.valor ELSE 0 END) AS resgates
  FROM public.aplicacao_movimentos m WHERE m.aplicacao_id = a.id AND s.data IS NOT NULL AND m.data > s.data) dep ON true;
GRANT SELECT ON public.aplicacoes_resumo TO app_runtime, app_backup;

-- ---------------- Gatilhos e RLS ----------------
CREATE OR REPLACE FUNCTION public.aplicacao_movimentos_validar()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_investido numeric;
BEGIN
  IF NEW.tipo = 'resgate' THEN
    SELECT coalesce(sum(CASE WHEN tipo = 'aporte' THEN valor WHEN tipo = 'resgate' THEN -valor ELSE 0 END), 0)
      INTO v_investido FROM public.aplicacao_movimentos WHERE aplicacao_id = NEW.aplicacao_id;
    IF NEW.valor > v_investido + 0.005 AND NEW.valor > coalesce((SELECT valor_atual FROM public.aplicacoes_resumo WHERE id = NEW.aplicacao_id), 0) THEN
      RAISE EXCEPTION 'O resgate é maior que o valor da aplicação.' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['planos', 'aplicacoes', 'plano_fontes', 'aplicacao_movimentos'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.carimbar()', t || '_carimbar', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.proibir_exclusao()', t || '_sem_exclusao', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.proibir_exclusao()', t || '_sem_truncate', t);
    EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.auditar()', t || '_auditar', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', t);
    EXECUTE format('GRANT SELECT ON public.%I TO app_backup', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO app_runtime USING ((SELECT public.pode_planejar()))', t || ': leitura', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO app_runtime WITH CHECK ((SELECT public.pode_planejar()))', t || ': inclusão', t);
  END LOOP;
END $$;

-- Movimento é imutável: só leitura e inclusão. Os demais também podem ser alterados.
GRANT SELECT, INSERT ON public.aplicacao_movimentos TO app_runtime;
GRANT SELECT, INSERT, UPDATE ON public.planos, public.aplicacoes, public.plano_fontes TO app_runtime;
CREATE POLICY "planos: alteração" ON public.planos FOR UPDATE TO app_runtime
  USING ((SELECT public.pode_planejar())) WITH CHECK ((SELECT public.pode_planejar()));
CREATE POLICY "aplicacoes: alteração" ON public.aplicacoes FOR UPDATE TO app_runtime
  USING ((SELECT public.pode_planejar())) WITH CHECK ((SELECT public.pode_planejar()));
CREATE POLICY "plano_fontes: alteração" ON public.plano_fontes FOR UPDATE TO app_runtime
  USING ((SELECT public.pode_planejar())) WITH CHECK ((SELECT public.pode_planejar()));

CREATE TRIGGER aplicacao_movimentos_sem_alteracao BEFORE UPDATE ON public.aplicacao_movimentos
  FOR EACH ROW EXECUTE FUNCTION public.proibir_exclusao();
CREATE TRIGGER aplicacao_movimentos_validar BEFORE INSERT ON public.aplicacao_movimentos
  FOR EACH ROW EXECUTE FUNCTION public.aplicacao_movimentos_validar();
