/**
 * Contratos com clientes: planejado x realizado (migração 0016).
 * Ler: perfis financeiros. Cadastrar/alterar: financeiro (também no RLS).
 *
 * - Parcelas a receber = títulos de natureza "receber" ligados ao contrato. O PLANO do
 *   contrato fica guardado (valor/vencimento planejados) e a parcela pode ser editada
 *   quando o recebimento real é diferente do previsto.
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

export interface Parcela {
  id: string;
  descricao: string;
  vencimento: string;
  valor_bruto: string;
  valor_planejado: string | null;
  vencimento_planejado: string | null;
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
  parcelas: Parcela[];
  rubricas: Rubrica[];
  custos: CustoConta[];
  /** Tudo em centavos. */
  resumo: {
    valor_contrato: number;
    planejado_parcelas: number;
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
        `SELECT t.id, t.descricao, t.vencimento::text, t.valor_bruto::text,
                t.valor_planejado::text, t.vencimento_planejado::text,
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
      const vivas = parcelas.rows.filter((p) => p.situacao_gravada !== "cancelada");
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
        parcelas: parcelas.rows,
        rubricas: rubricas.rows,
        custos: custos.rows,
        resumo: {
          valor_contrato,
          planejado_parcelas: soma(vivas.map((p) => p.valor_planejado ?? p.valor_bruto)),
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
  /** Só ao criar: gera o plano de parcelas mensais iguais (0 = sem parcelas). */
  parcelas: z.number().int().min(0).max(120).default(0),
  primeiro_vencimento: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .pipe(dataIso.nullable())
    .default(null),
});

export const salvarContrato = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) => campoContrato.parse(d))
  .handler(async ({ data, context }) => {
    if (data.fim && data.fim < data.inicio)
      throw new ErroApp("O fim da vigência não pode ser antes do início.");
    if (!data.id && data.parcelas > 0 && !data.primeiro_vencimento)
      throw new ErroApp("Informe o primeiro vencimento para gerar as parcelas.");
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
      if (data.parcelas > 0)
        await inserirPlano(
          db,
          id,
          data.parceiro_id,
          data.nome,
          deBanco(data.valor_total),
          data.parcelas,
          data.primeiro_vencimento!,
        );
      return { id };
    });
  });

type Cliente = {
  query: <T = unknown>(
    sql: string,
    p?: unknown[],
  ) => Promise<{ rows: T[]; rowCount: number | null }>;
};

/** Soma n meses a uma data ISO mantendo o dia (ou o último dia do mês, se não existir). */
function somarMeses(iso: string, n: number): string {
  const [a, m, d] = iso.split("-").map(Number) as [number, number, number];
  const total = a * 12 + (m - 1) + n;
  const ano = Math.floor(total / 12);
  const mes = (total % 12) + 1;
  const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const p2 = (x: number) => String(x).padStart(2, "0");
  return `${ano}-${p2(mes)}-${p2(Math.min(d, ultimo))}`;
}
export { somarMeses };

async function categoriaDeReceita(db: Cliente): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM categorias WHERE ativa AND tipo = 'receita'
     ORDER BY (nome = 'Receita de contratos') DESC, lower(nome) LIMIT 1`,
  );
  if (!rows[0])
    throw new ErroApp("Não há categoria de receita. Peça ao contador ou à TI para cadastrar.");
  return rows[0].id;
}

async function inserirPlano(
  db: Cliente,
  contratoId: string,
  parceiroId: string,
  nome: string,
  totalCentavos: number,
  quantidade: number,
  primeiro: string,
) {
  const categoria = await categoriaDeReceita(db);
  const base = Math.floor(totalCentavos / quantidade);
  const resto = totalCentavos - base * quantidade;
  for (let i = 0; i < quantidade; i++) {
    const valor = paraBanco(i === quantidade - 1 ? base + resto : base);
    const venc = somarMeses(primeiro, i);
    await db.query(
      `INSERT INTO titulos (natureza, parceiro_id, descricao, categoria_id, competencia, vencimento,
                            valor_bruto, contrato_id, valor_planejado, vencimento_planejado, origem)
       VALUES ('receber', $1, $2, $3, $4, $5, $6, $7, $6, $5, 'contrato')`,
      [
        parceiroId,
        `Parcela ${i + 1}/${quantidade} · ${nome}`.slice(0, 200),
        categoria,
        `${venc.slice(0, 7)}-01`,
        venc,
        valor,
        contratoId,
      ],
    );
  }
}

/** Gera o plano de parcelas de um contrato que ainda não tem nenhuma. */
export const gerarParcelas = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) =>
    z
      .object({
        contrato_id: uuid,
        parcelas: z.number().int().min(1).max(120),
        primeiro_vencimento: dataIso,
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (db) => {
      const ct = await db.query<{ parceiro_id: string; nome: string; valor_total: string }>(
        "SELECT parceiro_id, nome, valor_total::text FROM contratos WHERE id = $1",
        [data.contrato_id],
      );
      if (!ct.rows[0]) throw naoEncontrado();
      const ja = await db.query<{ n: string }>(
        "SELECT count(*) AS n FROM titulos WHERE contrato_id = $1 AND natureza = 'receber'",
        [data.contrato_id],
      );
      if (Number(ja.rows[0]!.n) > 0)
        throw new ErroApp("Este contrato já tem parcelas. Edite ou adicione uma por uma.");
      await inserirPlano(
        db,
        data.contrato_id,
        ct.rows[0].parceiro_id,
        ct.rows[0].nome,
        deBanco(ct.rows[0].valor_total),
        data.parcelas,
        data.primeiro_vencimento,
      );
      return { ok: true as const };
    }),
  );

/** Parcela a receber: nova (avulsa) ou ajuste de uma existente. O plano original não muda. */
export const salvarParcela = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) =>
    z
      .object({
        id: uuid.optional(),
        contrato_id: uuid,
        descricao: z.string().trim().min(2, "Informe a descrição.").max(200),
        vencimento: dataIso,
        valor: dinheiroPositivo("Valor inválido. Use o formato 1.234,56."),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (db) => {
      const competencia = `${data.vencimento.slice(0, 7)}-01`;
      if (!data.id) {
        const ct = await db.query<{ parceiro_id: string }>(
          "SELECT parceiro_id FROM contratos WHERE id = $1",
          [data.contrato_id],
        );
        if (!ct.rows[0]) throw naoEncontrado();
        const categoria = await categoriaDeReceita(db);
        const { rows } = await db.query<{ id: string }>(
          `INSERT INTO titulos (natureza, parceiro_id, descricao, categoria_id, competencia, vencimento,
                                valor_bruto, contrato_id, origem)
           VALUES ('receber', $1, $2, $3, $4, $5, $6, $7, 'contrato') RETURNING id`,
          [
            ct.rows[0].parceiro_id,
            data.descricao,
            categoria,
            competencia,
            data.vencimento,
            data.valor,
            data.contrato_id,
          ],
        );
        return { id: rows[0]!.id };
      }
      const r = await db.query(
        `UPDATE titulos SET descricao = $1, competencia = $2, vencimento = $3, valor_bruto = $4
         WHERE id = $5 AND natureza = 'receber' AND contrato_id = $6`,
        [data.descricao, competencia, data.vencimento, data.valor, data.id, data.contrato_id],
      );
      if (!r.rowCount) throw naoEncontrado();
      return { id: data.id };
    }),
  );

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
