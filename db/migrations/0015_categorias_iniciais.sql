-- ============================================================
-- 0015 — Lista inicial e enxuta de categorias
--
-- Montada a partir das planilhas de contas do financeiro (geral e mensais).
-- Poucas e bem definidas: o detalhe do gasto vai na descrição da conta, não em
-- categoria nova. Sem conta contábil (o contador indica depois, D44).
-- Quem cria/edita categorias: contador e TI (tela Cadastros › Categorias).
-- Reexecutável: nomes que já existem são mantidos.
-- ============================================================
ALTER TABLE public.categorias NO FORCE ROW LEVEL SECURITY;

INSERT INTO public.categorias (nome, tipo, exige_documento_fiscal) VALUES
  ('Prestadores de serviço (PJ)',        'despesa',       true),
  ('Folha CLT e encargos',               'despesa',       false),
  ('Aluguel e ocupação',                 'despesa',       true),
  ('Água, energia e telefonia',          'despesa',       true),
  ('Manutenção e reforma',               'despesa',       true),
  ('Limpeza e materiais',                'despesa',       true),
  ('Contabilidade e taxas profissionais','despesa',       true),
  ('Financiamentos e empréstimos',       'despesa',       false),
  ('Viagens e milhas',                   'despesa',       true),
  ('Sócios (retiradas e reembolsos)',    'despesa',       false),
  ('Outras despesas',                    'despesa',       true),
  ('Impostos federais',                  'imposto',       false),
  ('ISS e impostos municipais',          'imposto',       false),
  ('Receita de contratos',               'receita',       true),
  ('Outras receitas',                    'receita',       true),
  ('Transferência entre contas',         'transferencia', false),
  ('Investimentos',                      'investimento',  false)
ON CONFLICT (nome) DO NOTHING;

ALTER TABLE public.categorias FORCE ROW LEVEL SECURITY;
