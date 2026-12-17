/**
 * Contratos com clientes (migrações 0016 e 0017).
 * Ler: perfis financeiros. Cadastrar/alterar: financeiro (também no RLS).
 *
 * - Itens = subprodutos do contrato, cada um com valor e prazo. A situação do item é derivada da
 *   cobrança: sem cobrança = não faturado · cobrança aberta = faturado · cobrança paga = pago.
 * - Medição = uma conta a receber (título "receber") do contrato que reúne os itens escolhidos.
 * - Custos: rubricas previstas (prestadores, custos diretos, overhead…) + contas a pagar
 *   ligadas ao contrato. "Rateio" (overhead) é custo interno: conta como realizado, sem conta a pagar.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { deBanco, deTexto, paraBanco } from "@/lib/dominio/dinheiro";
import { comPerfil } from "@/lib/middleware";
import { ErroApp, naoEncontrado } from "@/lib/server/erros";

export const SITUACOES_CONTRATO = ["em_andamento", "suspenso", "encerrado"] as const;
export type SituacaoContrato = (typeof SITUACOES_CONTRATO)[number];
export const ROTULO_SITUACAO_CONTRATO: Record<SituacaoContrato, string> = {
  em_andamento: "Em andamento",
  suspenso: "Suspenso",
  encerrado: "Encerrado",
};

export const TIPOS_CUSTO = ["prestador", "direto", "overhead", "imposto", "outro"] as const;
export type TipoCusto = (typeof TIPOS_CUSTO)[number];
export const ROTULO_TIPO_CUSTO: Record<TipoCusto, string> = {
  prestador: "Prestador de serviço",
  direto: "Custo direto (software etc.)",
  overhead: "Overhead (rateio)",
  imposto: "Imposto",
  outro: "Outro",
};

const HOJE = "(now() AT TIME ZONE 'America/Sao_Paulo')::date";
const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data.");
const uuid = z.string().uuid();

/* ------------------------------ listagem ------------------------------ */

export interface ContratoLinha {
  id: string;
  nome: string;
  numero: string | null;
  cliente: string;
  valor_total: string;
  inicio: string;
  fim: string | null;
  situacao: SituacaoContrato;
  recebido: string;
  a_receber: string;
  custos_previstos: string;
  custos_realizados: string;
}

/** Soma o realizado de custos: contas a pagar pagas + rateios (overhead interno). */
const CUSTOS_REALIZADOS = `
  coalesce((SELECT sum(b.valor_total) FROM titulos t JOIN baixas b ON b.titulo_id = t.id
            WHERE t.contrato_id = c.id AND t.natureza = 'pagar'), 0)
  + coalesce((SELECT sum(k.valor_previsto) FROM contrato_custos k
              WHERE k.contrato_id = c.id AND k.ativo AND k.rateio), 0)`;

export const listarContratos = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .handler(async ({ context }) =>
    context.banco(async (db) => {
      const { rows } = await db.query<ContratoLinha>(
        `SELECT c.id, c.nome, c.numero, p.razao_social AS cliente, c.valor_total::text, c.inicio::text,
                c.fim::text, c.situacao::text AS situacao,
                coalesce((SELECT sum(b.valor_total) FROM titulos t JOIN baixas b ON b.titulo_id = t.id
                          WHERE t.contrato_id = c.id AND t.natureza = 'receber'), 0)::text AS recebido,
                coalesce((SELECT sum(t.valor_bruto) FROM titulos t
                          WHERE t.contrato_id = c.id AND t.natureza = 'receber'
                            AND t.situacao = 'prevista'), 0)::text AS a_receber,
                coalesce((SELECT sum(k.valor_previsto) FROM contrato_custos k
                          WHERE k.contrato_id = c.id AND k.ativo), 0)::text AS custos_previstos,
                (${CUSTOS_REALIZADOS})::text AS custos_realizados
         FROM contratos c JOIN parceiros p ON p.id = c.parceiro_id
         ORDER BY (c.situacao = 'encerrado'), lower(p.razao_social), lower(c.nome)`,
      );
      return rows;
    }),
  );

/** Clientes (parceiros ativos cliente/ambos) para o cadastro do contrato. */
export const opcoesContrato = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .handler(async ({ context }) =>
    context.banco(async (db) => {
      const { rows } = await db.query<{ id: string; nome: string }>(
        `SELECT id, razao_social AS nome FROM parceiros
         WHERE ativo AND papel IN ('cliente', 'ambos') ORDER BY lower(razao_social)`,
      );
      return rows;
    }),
  );

/* ------------------------------ detalhe ------------------------------ */

export type SituacaoItem = "nao_faturado" | "faturado" | "pago";
export const ROTULO_SITUACAO_ITEM: Record<SituacaoItem, string> = {
  nao_faturado: "Não faturado",
  faturado: "Faturado",
  pago: "Pago",
};

export interface Item {
  id: string;
  nome: string;
  descricao: string | null;
  valor: string;
  prazo: string | null;
  ativo: boolean;
  situacao: SituacaoItem;
  /** Medição (conta a receber) em que o item foi faturado. */
  medicao_id: string | null;
  /** Aditivo que acrescentou o item (nulo = contrato original). */
  aditivo_id: string | null;
  aditivo_numero: number | null;
  aditivo_situacao: SituacaoAditivo | null;
}

export type SituacaoAditivo = "em_negociacao" | "assinado";
export const ROTULO_SITUACAO_ADITIVO: Record<SituacaoAditivo, string> = {
  em_negociacao: "Em negociação",
  assinado: "Assinado",
};

/** Mudança de valor e/ou prazo de um item que já existia. */
export interface Ajuste {
  id: string;
  item_id: string;
  item_nome: string;
  valor_novo: string | null;
  prazo_novo: string | null;
  valor_anterior: string | null;
  prazo_anterior: string | null;
  /** Valor e prazo que o item tem agora (antes de assinar). */
  valor_item: string;
  prazo_item: string | null;
  ativo: boolean;
}

export interface Aditivo {
  id: string;
  numero: number;
  descricao: string;
  situacao: SituacaoAditivo;
  data_assinatura: string | null;
  novo_fim: string | null;
  fim_anterior: string | null;
  ajustes: Ajuste[];
  /** Efeito no valor do contrato, em centavos (previsto enquanto em negociação). */
  efeito_valor: number;
}

/** Item que já vale: ativo e, se veio de aditivo, com o aditivo assinado. */
export const itemVigente = (i: Pick<Item, "ativo" | "aditivo_situacao">) =>
  i.ativo && i.aditivo_situacao !== "em_negociacao";

/** Medição: conta a receber do contrato, com os itens que ela reúne. */
export interface Parcela {
  id: string;
  numero_documento: string | null;
  itens: string[];
  descricao: string;
  vencimento: string;
  valor_bruto: string;
  situacao: "prevista" | "vencida" | "paga" | "cancelada";
  situacao_gravada: "prevista" | "paga" | "cancelada";
  dias_atraso: number;
  data_pagamento: string | null;
  valor_pago: string | null;
  motivo_cancelamento: string | null;
}

export interface Rubrica {
  id: string;
  tipo: TipoCusto;
  descricao: string;
  valor_previsto: string;
  rateio: boolean;
  ativo: boolean;
  /** Pago + (rateio: o próprio valor) e ainda a pagar, em reais (texto do banco). */
  realizado: string;
  a_pagar: string;
}

export interface CustoConta {
  id: string;
  parceiro: string;
  descricao: string;
  vencimento: string;
  valor_bruto: string;
  valor_a_definir: boolean;
  situacao: "prevista" | "vencida" | "paga" | "cancelada";
  rubrica: string | null;
}

export interface DetalheContrato {
  contrato: {
    id: string;
    parceiro_id: string;
    cliente: string;
    nome: string;
    numero: string | null;
    valor_total: string;
    inicio: string;
    fim: string | null;
    situacao: SituacaoContrato;
    observacao: string | null;
  };
  itens: Item[];
  aditivos: Aditivo[];
  /** Medições (contas a receber) do contrato. */
  parcelas: Parcela[];
  rubricas: Rubrica[];
  custos: CustoConta[];
  /** Tudo em centavos. */
  resumo: {
    valor_contrato: number;
    /** Valor do contrato original e quanto os aditivos assinados acrescentaram. */
    valor_original: number;
    valor_aditivos: number;
    /** Soma dos itens vigentes por situação. */
    nao_faturado: number;
    faturado: number;
    pago: number;
    recebido: number;
    a_receber: number;
    custos_previstos: number;
    custos_pagos: number;
    custos_a_pagar: number;
    margem_prevista: number;
    margem_atual: number;
  };
}

export const detalheContrato = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .validator((d: unknown) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) =>
    context.banco(async (db): Promise<DetalheContrato> => {
      const ct = await db.query<DetalheContrato["contrato"]>(
        `SELECT c.id, c.parceiro_id, p.razao_social AS cliente, c.nome, c.numero, c.valor_total::text,
                c.inicio::text, c.fim::text, c.situacao::text AS situacao, c.observacao
         FROM contratos c JOIN parceiros p ON p.id = c.parceiro_id WHERE c.id = $1`,
        [data.id],
      );
      if (!ct.rows[0]) throw naoEncontrado();
      const situacao = `CASE WHEN t.situacao = 'prevista' AND t.vencimento < ${HOJE} THEN 'vencida'
                             ELSE t.situacao::text END`;
      const parcelas = await db.query<Parcela>(
        `SELECT t.id, t.numero_documento, t.descricao, t.vencimento::text, t.valor_bruto::text,
                coalesce((SELECT array_agg(i.nome ORDER BY i.nome) FROM contrato_itens i
                          WHERE i.titulo_id = t.id), '{}') AS itens,
                ${situacao} AS situacao, t.situacao::text AS situacao_gravada,
                CASE WHEN t.situacao = 'prevista' AND t.vencimento < ${HOJE}
                     THEN (${HOJE} - t.vencimento) ELSE 0 END AS dias_atraso,
                b.data_efetiva::text AS data_pagamento, b.valor_total::text AS valor_pago,
                t.motivo_cancelamento
         FROM titulos t LEFT JOIN baixas b ON b.titulo_id = t.id
         WHERE t.contrato_id = $1 AND t.natureza = 'receber'
         ORDER BY t.vencimento, t.criado_em`,
        [data.id],
      );
      const itens = await db.query<Item>(
        `SELECT i.id, i.nome, i.descricao, i.valor::text, i.prazo::text, i.ativo,
                CASE WHEN i.titulo_id IS NULL OR t.situacao = 'cancelada' THEN 'nao_faturado'
                     WHEN t.situacao = 'paga' THEN 'pago' ELSE 'faturado' END AS situacao,
                CASE WHEN t.situacao = 'cancelada' THEN NULL ELSE i.titulo_id END AS medicao_id,
                i.aditivo_id, ad.numero AS aditivo_numero, ad.situacao::text AS aditivo_situacao
         FROM contrato_itens i LEFT JOIN titulos t ON t.id = i.titulo_id
         LEFT JOIN contrato_aditivos ad ON ad.id = i.aditivo_id
         WHERE i.contrato_id = $1 ORDER BY i.ativo DESC, i.prazo NULLS LAST, i.criado_em`,
        [data.id],
      );
      const aditivosDb = await db.query<Omit<Aditivo, "ajustes" | "efeito_valor">>(
        `SELECT id, numero, descricao, situacao::text AS situacao, data_assinatura::text,
                novo_fim::text, fim_anterior::text
         FROM contrato_aditivos WHERE contrato_id = $1 ORDER BY numero`,
        [data.id],
      );
      const ajustesDb = await db.query<Ajuste & { aditivo_id: string }>(
        `SELECT a.id, a.aditivo_id, a.item_id, i.nome AS item_nome, a.valor_novo::text, a.prazo_novo::text,
                a.valor_anterior::text, a.prazo_anterior::text, i.valor::text AS valor_item,
                i.prazo::text AS prazo_item, a.ativo
         FROM contrato_aditivo_ajustes a JOIN contrato_itens i ON i.id = a.item_id
         JOIN contrato_aditivos ad ON ad.id = a.aditivo_id
         WHERE ad.contrato_id = $1 ORDER BY a.criado_em`,
        [data.id],
      );
      const original = await db.query<{ total: string }>(
        `SELECT coalesce(sum(coalesce(
                  (SELECT a.valor_anterior FROM contrato_aditivo_ajustes a
                   JOIN contrato_aditivos ad ON ad.id = a.aditivo_id
                   WHERE a.item_id = i.id AND a.ativo AND ad.situacao = 'assinado'
                     AND a.valor_anterior IS NOT NULL
                   ORDER BY ad.numero LIMIT 1), i.valor)), 0)::text AS total
         FROM contrato_itens i WHERE i.contrato_id = $1 AND i.ativo AND i.aditivo_id IS NULL`,
        [data.id],
      );
      const rubricas = await db.query<Rubrica>(
        `SELECT k.id, k.tipo::text AS tipo, k.descricao, k.valor_previsto::text, k.rateio, k.ativo,
                (CASE WHEN k.rateio THEN k.valor_previsto
                      ELSE coalesce((SELECT sum(b.valor_total) FROM titulos t JOIN baixas b ON b.titulo_id = t.id
                                     WHERE t.contrato_custo_id = k.id), 0) END)::text AS realizado,
                coalesce((SELECT sum(t.valor_bruto) FROM titulos t
                          WHERE t.contrato_custo_id = k.id AND t.situacao = 'prevista'), 0)::text AS a_pagar
         FROM contrato_custos k WHERE k.contrato_id = $1 ORDER BY k.ativo DESC, k.criado_em`,
        [data.id],
      );
      const custos = await db.query<CustoConta>(
        `SELECT t.id, p.razao_social AS parceiro, t.descricao, t.vencimento::text, t.valor_bruto::text,
                t.valor_a_definir, ${situacao} AS situacao, k.descricao AS rubrica
         FROM titulos t JOIN parceiros p ON p.id = t.parceiro_id
         LEFT JOIN contrato_custos k ON k.id = t.contrato_custo_id
         WHERE t.contrato_id = $1 AND t.natureza = 'pagar' ORDER BY t.vencimento`,
        [data.id],
      );

      const soma = (xs: string[]) => xs.reduce((a, v) => a + deBanco(v), 0);
      const ativos = itens.rows.filter(itemVigente);
      const aditivos: Aditivo[] = aditivosDb.rows.map((ad) => {
        const ajustes = ajustesDb.rows.filter((x) => x.aditivo_id === ad.id);
        const novos = itens.rows
          .filter((i) => i.aditivo_id === ad.id && i.ativo)
          .reduce((acc, i) => acc + deBanco(i.valor), 0);
        const mudancas = ajustes
          .filter((x) => x.ativo && x.valor_novo !== null)
          .reduce(
            (acc, x) => acc + deBanco(x.valor_novo!) - deBanco(x.valor_anterior ?? x.valor_item),
            0,
          );
        return { ...ad, ajustes, efeito_valor: novos + mudancas };
      });
      const porSituacao = (sit: SituacaoItem) =>
        soma(ativos.filter((i) => i.situacao === sit).map((i) => i.valor));
      const pagasReceber = parcelas.rows.filter((p) => p.situacao_gravada === "paga");
      const recebido = soma(pagasReceber.map((p) => p.valor_pago ?? "0"));
      const a_receber = soma(
        parcelas.rows.filter((p) => p.situacao_gravada === "prevista").map((p) => p.valor_bruto),
      );
      const custos_previstos = soma(
        rubricas.rows.filter((r) => r.ativo).map((r) => r.valor_previsto),
      );
      const custos_pagos = soma(rubricas.rows.filter((r) => r.ativo).map((r) => r.realizado));
      const avulsosPagos = await db.query<{ total: string }>(
        `SELECT coalesce(sum(b.valor_total), 0)::text AS total FROM titulos t JOIN baixas b ON b.titulo_id = t.id
         WHERE t.contrato_id = $1 AND t.natureza = 'pagar' AND t.contrato_custo_id IS NULL`,
        [data.id],
      );
      const pagos = custos_pagos + deBanco(avulsosPagos.rows[0]!.total);
      const custos_a_pagar = soma(
        custos.rows
          .filter((x) => x.situacao === "prevista" || x.situacao === "vencida")
          .map((x) => x.valor_bruto),
      );
      const valor_contrato = deBanco(ct.rows[0].valor_total);
      return {
        contrato: ct.rows[0],
        itens: itens.rows,
        aditivos,
        parcelas: parcelas.rows,
        rubricas: rubricas.rows,
        custos: custos.rows,
        resumo: {
          valor_contrato,
          valor_original: deBanco(original.rows[0]!.total),
          valor_aditivos: valor_contrato - deBanco(original.rows[0]!.total),
          nao_faturado: porSituacao("nao_faturado"),
          faturado: porSituacao("faturado"),
          pago: porSituacao("pago"),
          recebido,
          a_receber,
          custos_previstos,
          custos_pagos: pagos,
          custos_a_pagar,
          margem_prevista: valor_contrato - custos_previstos,
          margem_atual: recebido - pagos,
        },
      };
    }),
  );

/* ------------------------------ cadastro ------------------------------ */

const dinheiroPositivo = (msg: string) =>
  z
    .string()
    .trim()
    .max(30)
    .transform((v) => {
      try {
        const c = deTexto(v);
        if (c <= 0) throw new Error();
        return paraBanco(c);
      } catch {
        throw new ErroApp(msg);
      }
    });

const campoContrato = z.object({
  id: uuid.optional(),
  parceiro_id: uuid.or(
    z.literal("").transform(() => {
      throw new ErroApp("Escolha o cliente.");
    }),
  ),
  nome: z.string().trim().min(2, "Informe o nome do contrato.").max(160),
  numero: z
    .string()
    .trim()
    .max(60)
    .transform((v) => (v === "" ? null : v)),
  valor_total: dinheiroPositivo("Valor do contrato inválido. Use o formato 1.234,56."),
  inicio: dataIso,
  fim: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .pipe(dataIso.nullable()),
  situacao: z.enum(SITUACOES_CONTRATO),
  observacao: z
    .string()
    .trim()
    .max(1000)
    .transform((v) => (v === "" ? null : v)),
});

export const salvarContrato = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) => campoContrato.parse(d))
  .handler(async ({ data, context }) => {
    if (data.fim && data.fim < data.inicio)
      throw new ErroApp("O fim da vigência não pode ser antes do início.");
    return context.banco(async (db) => {
      if (data.id) {
        const r = await db.query(
          `UPDATE contratos SET parceiro_id=$1, nome=$2, numero=$3, valor_total=$4, inicio=$5,
                  fim=$6, situacao=$7, observacao=$8 WHERE id = $9`,
          [
            data.parceiro_id,
            data.nome,
            data.numero,
            data.valor_total,
            data.inicio,
            data.fim,
            data.situacao,
            data.observacao,
            data.id,
          ],
        );
        if (!r.rowCount) throw naoEncontrado();
        return { id: data.id };
      }
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO contratos (parceiro_id, nome, numero, valor_total, inicio, fim, situacao, observacao)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [
          data.parceiro_id,
          data.nome,
          data.numero,
          data.valor_total,
          data.inicio,
          data.fim,
          data.situacao,
          data.observacao,
        ],
      );
      const id = rows[0]!.id;
      return { id };
    });
  });

type Cliente = {
  query: <T = unknown>(
    sql: string,
    p?: unknown[],
  ) => Promise<{ rows: T[]; rowCount: number | null }>;
};

async function categoriaDeReceita(db: Cliente): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM categorias WHERE ativa AND tipo = 'receita'
     ORDER BY (nome = 'Receita de contratos') DESC, lower(nome) LIMIT 1`,
  );
  if (!rows[0])
    throw new ErroApp("Não há categoria de receita. Peça ao contador ou à TI para cadastrar.");
  return rows[0].id;
}

export const cancelarParcela = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) =>
    z
      .object({
        id: uuid,
        motivo: z.string().trim().min(5, "Explique o motivo (mínimo 5 letras).").max(300),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (db) => {
      const r = await db.query(
        `UPDATE titulos SET situacao = 'cancelada', motivo_cancelamento = $2
         WHERE id = $1 AND natureza = 'receber'`,
        [data.id, data.motivo],
      );
      if (!r.rowCount) throw naoEncontrado();
      return { id: data.id };
    }),
  );

/** Rubrica de custo do contrato (prestador, custo direto, overhead…). */
export const salvarRubrica = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) =>
    z
      .object({
        id: uuid.optional(),
        contrato_id: uuid,
        tipo: z.enum(TIPOS_CUSTO),
        descricao: z.string().trim().min(2, "Informe a descrição.").max(160),
        valor_previsto: z
          .string()
          .trim()
          .max(30)
          .transform((v) => {
            try {
              return paraBanco(v === "" ? 0 : deTexto(v));
            } catch {
              throw new ErroApp("Valor inválido. Use o formato 1.234,56.");
            }
          }),
        rateio: z.boolean(),
        ativo: z.boolean().default(true),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (db) => {
      const v = [data.tipo, data.descricao, data.valor_previsto, data.rateio, data.ativo];
      if (!data.id) {
        const { rows } = await db.query<{ id: string }>(
          `INSERT INTO contrato_custos (tipo, descricao, valor_previsto, rateio, ativo, contrato_id)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
          [...v, data.contrato_id],
        );
        return { id: rows[0]!.id };
      }
      const r = await db.query(
        `UPDATE contrato_custos SET tipo=$1, descricao=$2, valor_previsto=$3, rateio=$4, ativo=$5
         WHERE id = $6 AND contrato_id = $7`,
        [...v, data.id, data.contrato_id],
      );
      if (!r.rowCount) throw naoEncontrado();
      return { id: data.id };
    }),
  );

/* ------------------------- itens e faturamento ------------------------- */

/** O valor do contrato acompanha a soma dos itens ativos (quando há itens). */
async function sincronizarValor(db: Cliente, contratoId: string) {
  await db.query(
    `UPDATE contratos SET valor_total = s.total
     FROM (SELECT sum(i.valor) AS total FROM contrato_itens i
           LEFT JOIN contrato_aditivos ad ON ad.id = i.aditivo_id
           WHERE i.contrato_id = $1 AND i.ativo
             AND (i.aditivo_id IS NULL OR ad.situacao = 'assinado')) s
     WHERE id = $1 AND s.total > 0`,
    [contratoId],
  );
}

/** Subproduto do contrato. Depois de faturado, o valor não muda (cancele a medição antes). */
export const salvarItem = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) =>
    z
      .object({
        id: uuid.optional(),
        contrato_id: uuid,
        nome: z.string().trim().min(2, "Informe o nome do item.").max(160),
        descricao: z
          .string()
          .trim()
          .max(500)
          .transform((v) => (v === "" ? null : v)),
        valor: dinheiroPositivo("Valor do item inválido. Use o formato 1.234,56."),
        prazo: z
          .string()
          .trim()
          .transform((v) => (v === "" ? null : v))
          .pipe(dataIso.nullable()),
        ativo: z.boolean().default(true),
        /** Só ao criar: item acrescentado por um aditivo ainda em negociação. */
        aditivo_id: uuid.optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (db) => {
      if (!data.id) {
        if (data.aditivo_id) await exigirAditivoAberto(db, data.aditivo_id, data.contrato_id);
        const { rows } = await db.query<{ id: string }>(
          `INSERT INTO contrato_itens (contrato_id, nome, descricao, valor, prazo, aditivo_id)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
          [
            data.contrato_id,
            data.nome,
            data.descricao,
            data.valor,
            data.prazo,
            data.aditivo_id ?? null,
          ],
        );
        await sincronizarValor(db, data.contrato_id);
        return { id: rows[0]!.id };
      }
      const atual = await db.query<{ valor: string; faturado: boolean }>(
        `SELECT i.valor::text, (i.titulo_id IS NOT NULL AND t.situacao <> 'cancelada') AS faturado
         FROM contrato_itens i LEFT JOIN titulos t ON t.id = i.titulo_id
         WHERE i.id = $1 AND i.contrato_id = $2`,
        [data.id, data.contrato_id],
      );
      const a = atual.rows[0];
      if (!a) throw naoEncontrado();
      if (a.faturado && (deBanco(a.valor) !== deBanco(data.valor) || !data.ativo))
        throw new ErroApp(
          "Este item já foi faturado: não dá para mudar o valor nem desativar. Cancele a medição primeiro.",
        );
      await db.query(
        `UPDATE contrato_itens SET nome=$1, descricao=$2, valor=$3, prazo=$4, ativo=$5
         WHERE id = $6 AND contrato_id = $7`,
        [data.nome, data.descricao, data.valor, data.prazo, data.ativo, data.id, data.contrato_id],
      );
      await sincronizarValor(db, data.contrato_id);
      return { id: data.id };
    }),
  );

/** Fatura os itens escolhidos: cria UMA conta a receber (medição) com a soma e liga os itens a ela. */
export const faturarItens = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) =>
    z
      .object({
        contrato_id: uuid,
        item_ids: z.array(uuid).min(1, "Escolha ao menos um item.").max(200),
        numero_documento: z
          .string()
          .trim()
          .max(60)
          .transform((v) => (v === "" ? null : v)),
        vencimento: dataIso,
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (db) => {
      const ct = await db.query<{ parceiro_id: string; nome: string }>(
        "SELECT parceiro_id, nome FROM contratos WHERE id = $1",
        [data.contrato_id],
      );
      if (!ct.rows[0]) throw naoEncontrado();
      const itens = await db.query<{ id: string; nome: string; valor: string; livre: boolean }>(
        `SELECT i.id, i.nome, i.valor::text,
                (i.titulo_id IS NULL OR t.situacao = 'cancelada') AS livre
         FROM contrato_itens i LEFT JOIN titulos t ON t.id = i.titulo_id
         LEFT JOIN contrato_aditivos ad ON ad.id = i.aditivo_id
         WHERE i.contrato_id = $1 AND i.ativo AND i.id = ANY($2::uuid[])
           AND (i.aditivo_id IS NULL OR ad.situacao = 'assinado')`,
        [data.contrato_id, data.item_ids],
      );
      if (itens.rows.length !== new Set(data.item_ids).size)
        throw new ErroApp(
          "Algum item escolhido não pode ser faturado (inexistente ou de aditivo ainda não assinado).",
        );
      const ja = itens.rows.find((i) => !i.livre);
      if (ja) throw new ErroApp(`O item “${ja.nome}” já foi faturado em outra medição.`);

      const total = itens.rows.reduce((a, i) => a + deBanco(i.valor), 0);
      const categoria = await categoriaDeReceita(db);
      const nomes = itens.rows.map((i) => i.nome).join(", ");
      const descricao =
        `Medição${data.numero_documento ? ` NF ${data.numero_documento}` : ""} · ${nomes}`.slice(
          0,
          200,
        );
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO titulos (natureza, parceiro_id, descricao, categoria_id, competencia, vencimento,
                              valor_bruto, contrato_id, numero_documento, origem)
         VALUES ('receber', $1, $2, $3, $4, $5, $6, $7, $8, 'contrato') RETURNING id`,
        [
          ct.rows[0].parceiro_id,
          descricao,
          categoria,
          `${data.vencimento.slice(0, 7)}-01`,
          data.vencimento,
          paraBanco(total),
          data.contrato_id,
          data.numero_documento,
        ],
      );
      await db.query("UPDATE contrato_itens SET titulo_id = $1 WHERE id = ANY($2::uuid[])", [
        rows[0]!.id,
        data.item_ids,
      ]);
      return { id: rows[0]!.id };
    }),
  );

/** Muda só nota fiscal e vencimento da medição (o valor é a soma dos itens). */
export const editarMedicao = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) =>
    z
      .object({
        id: uuid,
        numero_documento: z
          .string()
          .trim()
          .max(60)
          .transform((v) => (v === "" ? null : v)),
        vencimento: dataIso,
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (db) => {
      const r = await db.query(
        `UPDATE titulos SET numero_documento = $2, vencimento = $3, competencia = $4
         WHERE id = $1 AND natureza = 'receber' AND contrato_id IS NOT NULL`,
        [data.id, data.numero_documento, data.vencimento, `${data.vencimento.slice(0, 7)}-01`],
      );
      if (!r.rowCount) throw naoEncontrado();
      return { id: data.id };
    }),
  );

/* ------------------------------- aditivos ------------------------------- */

async function exigirAditivoAberto(db: Cliente, aditivoId: string, contratoId: string) {
  const { rows } = await db.query<{ situacao: string }>(
    "SELECT situacao::text AS situacao FROM contrato_aditivos WHERE id = $1 AND contrato_id = $2",
    [aditivoId, contratoId],
  );
  if (!rows[0]) throw naoEncontrado();
  if (rows[0].situacao !== "em_negociacao")
    throw new ErroApp("Este aditivo já foi assinado e não pode mais ser alterado.");
}

const dataOpcional = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v))
  .pipe(dataIso.nullable());

/** Cria (numeração automática: 1º, 2º…) ou edita um aditivo ainda em negociação. */
export const salvarAditivo = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) =>
    z
      .object({
        id: uuid.optional(),
        contrato_id: uuid,
        descricao: z.string().trim().min(2, "Descreva o aditivo.").max(500),
        novo_fim: dataOpcional,
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (db) => {
      if (data.id) {
        await exigirAditivoAberto(db, data.id, data.contrato_id);
        await db.query("UPDATE contrato_aditivos SET descricao = $1, novo_fim = $2 WHERE id = $3", [
          data.descricao,
          data.novo_fim,
          data.id,
        ]);
        return { id: data.id };
      }
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO contrato_aditivos (contrato_id, numero, descricao, novo_fim)
         SELECT $1, coalesce(max(numero), 0) + 1, $2, $3 FROM contrato_aditivos WHERE contrato_id = $1
         RETURNING id`,
        [data.contrato_id, data.descricao, data.novo_fim],
      );
      return { id: rows[0]!.id };
    }),
  );

/** Mudança de valor e/ou prazo de um item existente, dentro de um aditivo em negociação. */
export const salvarAjuste = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) =>
    z
      .object({
        id: uuid.optional(),
        contrato_id: uuid,
        aditivo_id: uuid,
        item_id: uuid,
        valor_novo: z
          .string()
          .trim()
          .max(30)
          .transform((v) => {
            if (v === "") return null;
            try {
              const c = deTexto(v);
              if (c <= 0) throw new Error();
              return paraBanco(c);
            } catch {
              throw new ErroApp("Valor inválido. Use o formato 1.234,56.");
            }
          }),
        prazo_novo: dataOpcional,
        ativo: z.boolean().default(true),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    if (data.valor_novo === null && data.prazo_novo === null)
      throw new ErroApp("Informe o novo valor e/ou o novo prazo do item.");
    return context.banco(async (db) => {
      await exigirAditivoAberto(db, data.aditivo_id, data.contrato_id);
      const item = await db.query<{ ok: boolean }>(
        `SELECT (i.aditivo_id IS NULL OR ad.situacao = 'assinado') AS ok
         FROM contrato_itens i LEFT JOIN contrato_aditivos ad ON ad.id = i.aditivo_id
         WHERE i.id = $1 AND i.contrato_id = $2`,
        [data.item_id, data.contrato_id],
      );
      if (!item.rows[0]) throw naoEncontrado();
      if (!item.rows[0].ok)
        throw new ErroApp(
          "Este item pertence a um aditivo ainda não assinado: edite o próprio item.",
        );
      if (!data.id) {
        const { rows } = await db.query<{ id: string }>(
          `INSERT INTO contrato_aditivo_ajustes (aditivo_id, item_id, valor_novo, prazo_novo)
           VALUES ($1,$2,$3,$4) RETURNING id`,
          [data.aditivo_id, data.item_id, data.valor_novo, data.prazo_novo],
        );
        return { id: rows[0]!.id };
      }
      const r = await db.query(
        `UPDATE contrato_aditivo_ajustes SET item_id=$1, valor_novo=$2, prazo_novo=$3, ativo=$4
         WHERE id = $5 AND aditivo_id = $6`,
        [data.item_id, data.valor_novo, data.prazo_novo, data.ativo, data.id, data.aditivo_id],
      );
      if (!r.rowCount) throw naoEncontrado();
      return { id: data.id };
    });
  });

/**
 * Assina o aditivo: a partir daqui ele vale. Os itens novos passam a contar, os ajustes são aplicados
 * (guardando o valor e o prazo anteriores) e a vigência do contrato é prorrogada, se for o caso.
 */
export const assinarAditivo = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) =>
    z.object({ id: uuid, contrato_id: uuid, data_assinatura: dataIso }).parse(d),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (db) => {
      await exigirAditivoAberto(db, data.id, data.contrato_id);
      const ad = await db.query<{ novo_fim: string | null }>(
        "SELECT novo_fim::text FROM contrato_aditivos WHERE id = $1",
        [data.id],
      );
      const ajustes = await db.query<{
        id: string;
        item_id: string;
        nome: string;
        valor_novo: string | null;
        prazo_novo: string | null;
        valor: string;
        prazo: string | null;
        faturado: boolean;
      }>(
        `SELECT a.id, a.item_id, i.nome, a.valor_novo::text, a.prazo_novo::text, i.valor::text AS valor,
                i.prazo::text AS prazo, (i.titulo_id IS NOT NULL AND t.situacao <> 'cancelada') AS faturado
         FROM contrato_aditivo_ajustes a JOIN contrato_itens i ON i.id = a.item_id
         LEFT JOIN titulos t ON t.id = i.titulo_id
         WHERE a.aditivo_id = $1 AND a.ativo`,
        [data.id],
      );
      for (const a of ajustes.rows) {
        if (a.faturado && a.valor_novo !== null && deBanco(a.valor_novo) !== deBanco(a.valor))
          throw new ErroApp(
            `O item “${a.nome}” já foi faturado: não dá para mudar o valor dele por aditivo.`,
          );
      }
      for (const a of ajustes.rows) {
        await db.query(
          "UPDATE contrato_aditivo_ajustes SET valor_anterior = $1, prazo_anterior = $2 WHERE id = $3",
          [a.valor, a.prazo, a.id],
        );
        await db.query(
          "UPDATE contrato_itens SET valor = coalesce($1, valor), prazo = coalesce($2, prazo) WHERE id = $3",
          [a.valor_novo, a.prazo_novo, a.item_id],
        );
      }
      let fimAnterior: string | null = null;
      if (ad.rows[0]!.novo_fim) {
        const c = await db.query<{ fim: string | null }>(
          "SELECT fim::text FROM contratos WHERE id = $1",
          [data.contrato_id],
        );
        fimAnterior = c.rows[0]!.fim;
        await db.query("UPDATE contratos SET fim = $1 WHERE id = $2", [
          ad.rows[0]!.novo_fim,
          data.contrato_id,
        ]);
      }
      await db.query(
        `UPDATE contrato_aditivos SET situacao = 'assinado', data_assinatura = $1, fim_anterior = $2
         WHERE id = $3`,
        [data.data_assinatura, fimAnterior, data.id],
      );
      await sincronizarValor(db, data.contrato_id);
      return { id: data.id };
    }),
  );
