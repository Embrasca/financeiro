/** Fluxo de caixa: contas a pagar e a receber numa lista só (somente leitura; edição usa as funções de cada tela). */
import { createServerFn } from "@tanstack/react-start";
import { comPerfil } from "@/lib/middleware";
import { gerarRecorrentesPendentes } from "@/lib/recorrencia";
import type { Titulo } from "@/lib/titulos.functions";

export interface LinhaFluxo extends Titulo {
  natureza: "pagar" | "receber";
}

const HOJE = "(now() AT TIME ZONE 'America/Sao_Paulo')::date";

export const listarFluxoCaixa = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .handler(async ({ context }) =>
    context.banco(async (c) => {
      await gerarRecorrentesPendentes(c, context.usuario.perfis);
      const { rows } = await c.query<LinhaFluxo>(
        `SELECT t.id, t.natureza::text AS natureza, t.parceiro_id, p.razao_social AS parceiro,
                t.descricao, t.numero_documento, t.categoria_id, cat.nome AS categoria,
                t.centro_custo_id, t.competencia::text, t.vencimento::text,
                t.valor_bruto::text, t.valor_a_definir,
                CASE WHEN t.situacao = 'prevista' AND t.vencimento < ${HOJE} THEN 'vencida'
                     ELSE t.situacao::text END AS situacao,
                t.situacao::text AS situacao_gravada, t.motivo_cancelamento, t.origem,
                CASE WHEN t.situacao = 'prevista' AND t.vencimento < ${HOJE}
                     THEN (${HOJE} - t.vencimento) ELSE 0 END AS dias_atraso,
                bx.data_efetiva::text AS data_pagamento, bx.valor_total::text AS valor_pago,
                coalesce(bx.principal, 0)::text AS valor_recebido,
                t.valor_liquido::text AS valor_liquido,
                t.contrato_id, t.contrato_custo_id, ct.nome AS contrato
         FROM titulos t
         LEFT JOIN contratos ct ON ct.id = t.contrato_id
         JOIN parceiros p ON p.id = t.parceiro_id
         JOIN categorias cat ON cat.id = t.categoria_id
         LEFT JOIN LATERAL (SELECT max(x.data_efetiva) AS data_efetiva, sum(x.valor_total) AS valor_total,
                                   sum(x.valor_principal) AS principal
                            FROM baixas_ativas x WHERE x.titulo_id = t.id) bx ON true
         ORDER BY t.vencimento, t.natureza DESC, lower(p.razao_social), t.descricao`,
      );
      return rows;
    }),
  );

export interface CartoesPainel {
  saldo_bancos: string;
  qtd_contas_bancarias: number;
  a_receber_7_dias: string;
  qtd_a_receber_7_dias: number;
}

/**
 * Cards do Painel. Saldo em bancos = saldo inicial de cada conta ativa + recebimentos (já sem as
 * retenções) − pagamentos registrados desde a data do saldo inicial. É o saldo do sistema, ainda
 * sem conciliação com o extrato.
 */
export const cartoesPainel = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .handler(async ({ context }) =>
    context.banco(async (c): Promise<CartoesPainel> => {
      const saldo = await c.query<{ saldo: string; qtd: string }>(
        `SELECT coalesce(sum(cb.saldo_inicial + coalesce(mov.liquido, 0)), 0)::text AS saldo, count(*)::text AS qtd
         FROM contas_bancarias cb
         LEFT JOIN LATERAL (
           SELECT sum(CASE WHEN t.natureza = 'receber' THEN b.valor_caixa ELSE -b.valor_total END) AS liquido
           FROM baixas_ativas b JOIN titulos t ON t.id = b.titulo_id
           WHERE b.conta_bancaria_id = cb.id AND b.data_efetiva >= cb.data_corte) mov ON true
         WHERE cb.ativa`,
      );
      const receber = await c.query<{ total: string; qtd: string }>(
        `SELECT coalesce(sum(t.valor_liquido - public.titulo_recebido(t.id)), 0)::text AS total, count(*)::text AS qtd
         FROM titulos t
         WHERE t.natureza = 'receber' AND t.situacao = 'prevista' AND NOT t.valor_a_definir
           AND t.vencimento BETWEEN ${HOJE} AND ${HOJE} + 7`,
      );
      return {
        saldo_bancos: saldo.rows[0]!.saldo,
        qtd_contas_bancarias: Number(saldo.rows[0]!.qtd),
        a_receber_7_dias: receber.rows[0]!.total,
        qtd_a_receber_7_dias: Number(receber.rows[0]!.qtd),
      };
    }),
  );
