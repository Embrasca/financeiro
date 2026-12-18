/**
 * Contas a pagar (títulos de natureza "pagar"). Ler: perfis financeiros.
 * Incluir/alterar/cancelar/importar: financeiro (também no RLS).
 * Sem exclusão: erro de cadastro → cancelar com motivo.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { deTexto, paraBanco } from "@/lib/dominio/dinheiro";
import { normalizarNome, sugerirCategoria } from "@/lib/dominio/importacao-contas";
import { interpretarDocumento } from "@/lib/dominio/parceiro";
import { comPerfil } from "@/lib/middleware";
import { gerarRecorrentesPendentes } from "@/lib/recorrencia";
import { ErroApp, naoEncontrado } from "@/lib/server/erros";

export type SituacaoTitulo = "prevista" | "vencida" | "paga" | "cancelada";

export interface Titulo {
  id: string;
  parceiro_id: string;
  parceiro: string;
  descricao: string;
  numero_documento: string | null;
  categoria_id: string;
  categoria: string;
  centro_custo_id: string | null;
  competencia: string;
  vencimento: string;
  valor_bruto: string;
  valor_a_definir: boolean;
  /** "vencida" = prevista com vencimento passado (calculada; não é gravada). */
  situacao: SituacaoTitulo;
  situacao_gravada: "prevista" | "paga" | "cancelada";
  motivo_cancelamento: string | null;
  origem: string;
  dias_atraso: number;
  /** Preenchidos quando a conta já foi paga (baixa). */
  data_pagamento: string | null;
  valor_pago: string | null;
  /** Só em contas a receber: parte já recebida (sem juros/multa) e valor líquido da conta. */
  valor_recebido?: string;
  valor_liquido?: string;
  contrato_id: string | null;
  contrato_custo_id: string | null;
  contrato: string | null;
}

const HOJE = "(now() AT TIME ZONE 'America/Sao_Paulo')::date";

export const listarTitulosPagar = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .handler(async ({ context }) =>
    context.banco(async (c) => {
      await gerarRecorrentesPendentes(c, context.usuario.perfis);
      const { rows } = await c.query<Titulo>(
        `SELECT t.id, t.parceiro_id, p.razao_social AS parceiro, t.descricao, t.numero_documento,
                t.categoria_id, cat.nome AS categoria, t.centro_custo_id,
                t.competencia::text, t.vencimento::text, t.valor_bruto::text, t.valor_a_definir,
                CASE WHEN t.situacao = 'prevista' AND t.vencimento < ${HOJE} THEN 'vencida'
                     ELSE t.situacao::text END AS situacao,
                t.situacao::text AS situacao_gravada, t.motivo_cancelamento, t.origem,
                CASE WHEN t.situacao = 'prevista' AND t.vencimento < ${HOJE}
                     THEN (${HOJE} - t.vencimento) ELSE 0 END AS dias_atraso,
                bx.data_efetiva::text AS data_pagamento, bx.valor_total::text AS valor_pago,
                t.contrato_id, t.contrato_custo_id, ct.nome AS contrato
         FROM titulos t
         LEFT JOIN contratos ct ON ct.id = t.contrato_id
         JOIN parceiros p ON p.id = t.parceiro_id
         JOIN categorias cat ON cat.id = t.categoria_id
         LEFT JOIN baixas bx ON bx.titulo_id = t.id
         WHERE t.natureza = 'pagar'
         ORDER BY t.vencimento, lower(p.razao_social), t.descricao`,
      );
      return rows;
    }),
  );

export interface OpcoesTitulo {
  contratos: { id: string; nome: string; custos: { id: string; nome: string }[] }[];
  parceiros: { id: string; nome: string }[];
  categorias: { id: string; nome: string; sem_conta: boolean }[];
  centros: { id: string; rotulo: string }[];
}

export const opcoesTituloPagar = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .handler(async ({ context }) =>
    context.banco(async (c): Promise<OpcoesTitulo> => {
      const parceiros = await c.query<{ id: string; nome: string }>(
        `SELECT id, razao_social AS nome FROM parceiros
         WHERE ativo AND papel IN ('fornecedor', 'ambos') ORDER BY lower(razao_social)`,
      );
      const categorias = await c.query<{ id: string; nome: string; sem_conta: boolean }>(
        `SELECT id, nome, conta_contabil_id IS NULL AS sem_conta FROM categorias
         WHERE ativa AND tipo IN ('despesa', 'imposto', 'transferencia', 'investimento')
         ORDER BY lower(nome)`,
      );
      const centros = await c.query<{ id: string; rotulo: string }>(
        `SELECT id, codigo || ' · ' || nome AS rotulo FROM centros_custo WHERE ativo ORDER BY codigo`,
      );
      const ct = await c.query<{ id: string; nome: string }>(
        `SELECT ct.id, ct.nome || ' · ' || p.razao_social AS nome FROM contratos ct
         JOIN parceiros p ON p.id = ct.parceiro_id
         WHERE ct.situacao <> 'encerrado' ORDER BY lower(ct.nome)`,
      );
      const cu = await c.query<{ id: string; contrato_id: string; nome: string }>(
        `SELECT k.id, k.contrato_id,
                k.descricao || coalesce(' · ' || ad.numero || 'º aditivo', '') AS nome
         FROM contrato_custos k LEFT JOIN contrato_aditivos ad ON ad.id = k.aditivo_id
         WHERE k.ativo AND NOT k.rateio ORDER BY lower(k.descricao)`,
      );
      const contratos = ct.rows.map((x) => ({
        ...x,
        custos: cu.rows
          .filter((r) => r.contrato_id === x.id)
          .map((r) => ({ id: r.id, nome: r.nome })),
      }));
      return {
        parceiros: parceiros.rows,
        categorias: categorias.rows,
        centros: centros.rows,
        contratos,
      };
    }),
  );

const uuidOuNulo = z
  .string()
  .uuid()
  .nullable()
  .or(z.literal("").transform(() => null));
const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe uma data válida.");

/** AAAA-MM-DD → primeiro dia do mês (competência). Valida que a data existe. */
export function competenciaDoVencimento(iso: string): string {
  const [a, m, d] = iso.split("-").map(Number) as [number, number, number];
  const x = new Date(Date.UTC(a, m - 1, d));
  if (x.getUTCFullYear() !== a || x.getUTCMonth() !== m - 1 || x.getUTCDate() !== d)
    throw new ErroApp("Data de vencimento inválida.");
  return `${String(a).padStart(4, "0")}-${String(m).padStart(2, "0")}-01`;
}

const campos = z.object({
  id: z.string().uuid().optional(),
  parceiro_id: z.string().uuid("Escolha o fornecedor."),
  descricao: z.string().trim().min(2, "Informe a descrição.").max(200),
  numero_documento: z
    .string()
    .trim()
    .max(60)
    .transform((v) => (v === "" ? null : v)),
  categoria_id: z.string().uuid("Escolha a categoria."),
  centro_custo_id: uuidOuNulo,
  vencimento: dataIso,
  /** Vazio quando "valor a definir". */
  valor: z.string().trim().max(30),
  valor_a_definir: z.boolean(),
  /** Contrato ao qual o custo pertence (opcional) e a rubrica de custo dele. */
  contrato_id: uuidOuNulo.default(null),
  contrato_custo_id: uuidOuNulo.default(null),
});

function valorDoFormulario(valor: string, aDefinir: boolean): string {
  if (aDefinir) return "0.00";
  const c = deTexto(valor);
  if (c <= 0)
    throw new ErroApp("O valor precisa ser maior que zero (ou marque “valor a definir”).");
  return paraBanco(c);
}

export const salvarTituloPagar = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) => campos.parse(d))
  .handler(async ({ data, context }) => {
    const valor = (() => {
      try {
        return valorDoFormulario(data.valor, data.valor_a_definir);
      } catch (e) {
        throw e instanceof ErroApp ? e : new ErroApp((e as Error).message);
      }
    })();
    const competencia = competenciaDoVencimento(data.vencimento);
    return context.banco(async (c) => {
      const v = [
        data.parceiro_id,
        data.descricao,
        data.numero_documento,
        data.categoria_id,
        data.centro_custo_id,
        competencia,
        data.vencimento,
        valor,
        data.valor_a_definir,
        data.contrato_id,
        data.contrato_custo_id,
      ];
      if (!data.id) {
        const { rows } = await c.query<{ id: string }>(
          `INSERT INTO titulos (natureza, parceiro_id, descricao, numero_documento, categoria_id,
                                centro_custo_id, competencia, vencimento, valor_bruto, valor_a_definir,
                                contrato_id, contrato_custo_id)
           VALUES ('pagar', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
          v,
        );
        return { id: rows[0]!.id };
      }
      const r = await c.query(
        `UPDATE titulos SET parceiro_id = $1, descricao = $2, numero_documento = $3,
                categoria_id = $4, centro_custo_id = $5, competencia = $6, vencimento = $7,
                valor_bruto = $8, valor_a_definir = $9, contrato_id = $10, contrato_custo_id = $11
         WHERE id = $12 AND natureza = 'pagar'`,
        [...v, data.id],
      );
      if (!r.rowCount) throw naoEncontrado();
      return { id: data.id };
    });
  });

export const cancelarTituloPagar = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        motivo: z.string().trim().min(5, "Explique o motivo (mínimo 5 letras).").max(300),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      const r = await c.query(
        `UPDATE titulos SET situacao = 'cancelada', motivo_cancelamento = $2
         WHERE id = $1 AND natureza = 'pagar'`,
        [data.id, data.motivo],
      );
      if (!r.rowCount) throw naoEncontrado();
      return { id: data.id };
    }),
  );

/* ---------------------------- importação da planilha ---------------------------- */

const linhaPrevia = z.object({
  chave: z.number().int(),
  descricao: z.string().trim().min(1).max(200),
  valor: z.number().int().nonnegative().nullable(),
});

export interface PreviaLinha {
  chave: number;
  parceiro_id: string | null;
  categoria_id: string | null;
  possivel_duplicada: boolean;
}

/**
 * Sugere, para cada linha lida, o fornecedor já cadastrado (nome igual), a categoria
 * (pelo nome) e se já existe uma conta igual (descrição + valor). Não grava nada.
 */
export const previaImportacaoPagar = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) => z.object({ linhas: z.array(linhaPrevia).min(1).max(400) }).parse(d))
  .handler(async ({ data, context }) =>
    context.banco(async (c): Promise<PreviaLinha[]> => {
      const parceiros = await c.query<{ id: string; nome: string; fantasia: string | null }>(
        `SELECT id, razao_social AS nome, nome_fantasia AS fantasia FROM parceiros
         WHERE ativo AND papel IN ('fornecedor', 'ambos')`,
      );
      const porNome = new Map<string, string>();
      for (const p of parceiros.rows) {
        porNome.set(normalizarNome(p.nome), p.id);
        if (p.fantasia) porNome.set(normalizarNome(p.fantasia), p.id);
      }
      const categorias = await c.query<{ id: string; nome: string }>(
        `SELECT id, nome FROM categorias
         WHERE ativa AND tipo IN ('despesa', 'imposto', 'transferencia', 'investimento')`,
      );
      const resultado: PreviaLinha[] = [];
      for (const l of data.linhas) {
        const existe = await c.query(
          `SELECT 1 FROM titulos WHERE natureza = 'pagar' AND situacao <> 'cancelada'
             AND lower(descricao) = lower($1) AND valor_bruto = $2 LIMIT 1`,
          [l.descricao, paraBanco(l.valor ?? 0)],
        );
        resultado.push({
          chave: l.chave,
          parceiro_id: porNome.get(normalizarNome(l.descricao)) ?? null,
          categoria_id: sugerirCategoria(l.descricao, categorias.rows)?.id ?? null,
          possivel_duplicada: (existe.rowCount ?? 0) > 0,
        });
      }
      return resultado;
    }),
  );

const linhaImportar = z
  .object({
    descricao: z.string().trim().min(2).max(200),
    vencimento: dataIso,
    valor: z.number().int().nonnegative().nullable(),
    parceiro_id: z.string().uuid().nullable(),
    parceiro_novo: z.string().trim().min(2).max(200).nullable(),
    categoria_id: z.string().uuid("Escolha a categoria de todas as linhas."),
  })
  .refine((l) => !!l.parceiro_id !== !!l.parceiro_novo, {
    message: "Cada linha precisa de um fornecedor.",
  });

/**
 * Grava as linhas confirmadas, numa transação só (tudo ou nada). Fornecedor novo é criado
 * incompleto (sem CPF/CNPJ) e reaproveitado entre linhas de mesmo nome.
 */
export const importarTitulosPagar = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) => z.object({ linhas: z.array(linhaImportar).min(1).max(400) }).parse(d))
  .handler(async ({ data, context }) => {
    const prontas = data.linhas.map((l) => ({
      ...l,
      competencia: competenciaDoVencimento(l.vencimento),
    }));
    return context.banco(async (c) => {
      const novos = new Map<string, string>(); // nome normalizado → id
      let parceirosNovos = 0;
      for (const l of prontas) {
        if (!l.parceiro_novo) continue;
        const chave = normalizarNome(l.parceiro_novo);
        if (novos.has(chave)) continue;
        const { rows } = await c.query<{ id: string }>(
          `INSERT INTO parceiros (razao_social, papel) VALUES ($1, 'fornecedor') RETURNING id`,
          [l.parceiro_novo],
        );
        novos.set(chave, rows[0]!.id);
        parceirosNovos++;
      }
      for (const l of prontas) {
        const parceiro = l.parceiro_id ?? novos.get(normalizarNome(l.parceiro_novo!))!;
        await c.query(
          `INSERT INTO titulos (natureza, parceiro_id, descricao, categoria_id, competencia,
                                vencimento, valor_bruto, valor_a_definir, origem)
           VALUES ('pagar', $1, $2, $3, $4, $5, $6, $7, 'importacao')`,
          [
            parceiro,
            l.descricao,
            l.categoria_id,
            l.competencia,
            l.vencimento,
            paraBanco(l.valor ?? 0),
            l.valor === null || l.valor === 0,
          ],
        );
      }
      return { criados: prontas.length, parceirosNovos };
    });
  });

/* ---------- Cadastro rápido, dentro do formulário (padrão "+ Adicionar novo" do CRM) ---------- */

const nomeRapido = z.object({
  nome: z.string().trim().min(2, "Digite ao menos 2 letras.").max(120),
});

/** Fornecedor novo com o essencial (nome, tipo e, se tiver, CPF/CNPJ). Reaproveita um já cadastrado. */
export const criarFornecedorRapido = createServerFn({ method: "POST" })
  .middleware([comPerfil("parceiros.editar")])
  .validator((d: unknown) =>
    z
      .object({
        nome: z.string().trim().min(2, "Digite ao menos 2 letras.").max(120),
        tipo: z.enum(["empresa", "pessoa"]).default("empresa"),
        documento: z.string().trim().max(30).default(""),
        papel: z.enum(["fornecedor", "cliente"]).default("fornecedor"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const doc = interpretarDocumento(data.tipo, data.documento);
    return context.banco(async (c) => {
      const existente = await c.query<{ id: string; razao_social: string; papel: string }>(
        `SELECT id, razao_social, papel::text AS papel FROM parceiros
         WHERE lower(trim(razao_social)) = lower($1) OR ($2::text IS NOT NULL AND cpf_cnpj = $2)
         LIMIT 1`,
        [data.nome, doc.cpf_cnpj],
      );
      if (existente.rows[0]) {
        const e = existente.rows[0];
        // Já existe só com o outro papel (ex.: fornecedor que agora é cliente): vira "ambos".
        if (e.papel !== "ambos" && e.papel !== data.papel)
          await c.query("UPDATE parceiros SET papel = 'ambos' WHERE id = $1", [e.id]);
        return { id: e.id, nome: e.razao_social, existia: true };
      }
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO parceiros (razao_social, papel, cpf_cnpj, tipo_pessoa, mei)
         VALUES ($1, $5::papel_parceiro, $2, $3, $4) RETURNING id`,
        [data.nome, doc.cpf_cnpj, doc.tipo_pessoa, doc.mei, data.papel],
      );
      return { id: rows[0]!.id, nome: data.nome, existia: false };
    });
  });

/** Centro de custo novo; o código (CC1, CC2…) é gerado sozinho. */
export const criarCentroRapido = createServerFn({ method: "POST" })
  .middleware([comPerfil("financeiro.ler")])
  .validator((d: unknown) => nomeRapido.parse(d))
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<{ id: string; rotulo: string }>(
        `INSERT INTO centros_custo (codigo, nome)
         SELECT 'CC' || (coalesce(max(substring(codigo from '^CC([0-9]+)$')::int), 0) + 1), $1
         FROM centros_custo
         RETURNING id, codigo || ' · ' || nome AS rotulo`,
        [data.nome],
      );
      return rows[0]!;
    }),
  );

/* ---------- Histórico de alterações de uma conta (migração 0013) ---------- */

export interface EventoHistorico {
  quando: string;
  quem: string;
  acao: string;
  antes: Record<string, string | number | boolean | null> | null;
  depois: Record<string, string | number | boolean | null> | null;
}

export const historicoTitulo = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<EventoHistorico>(
        "SELECT quando::text, quem, acao, antes, depois FROM public.titulo_historico($1)",
        [data.id],
      );
      return rows;
    }),
  );

/* ---------- Painel: resumo e fila de pendências ---------- */

export interface PendenciasPainel {
  a_pagar_7_dias: string;
  qtd_a_pagar_7_dias: number;
  vencidas_qtd: number;
  vencidas_total: string;
  vencidas: {
    id: string;
    parceiro: string;
    descricao: string;
    vencimento: string;
    dias_atraso: number;
    valor_bruto: string;
    valor_a_definir: boolean;
  }[];
  a_definir_qtd: number;
  sem_documento_qtd: number;
  categorias_pendentes_qtd: number;
}

export const pendenciasPainel = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .handler(async ({ context }) =>
    context.banco(async (c): Promise<PendenciasPainel> => {
      const resumo = await c.query<{
        a_pagar: string;
        qtd_a_pagar: string;
        venc_qtd: string;
        venc_total: string;
        a_definir: string;
      }>(
        `SELECT
           coalesce(sum(valor_bruto) FILTER (WHERE vencimento BETWEEN ${HOJE} AND ${HOJE} + 7), 0)::text AS a_pagar,
           count(*) FILTER (WHERE vencimento BETWEEN ${HOJE} AND ${HOJE} + 7) AS qtd_a_pagar,
           count(*) FILTER (WHERE vencimento < ${HOJE}) AS venc_qtd,
           coalesce(sum(valor_bruto) FILTER (WHERE vencimento < ${HOJE}), 0)::text AS venc_total,
           count(*) FILTER (WHERE valor_a_definir) AS a_definir
         FROM titulos WHERE natureza = 'pagar' AND situacao = 'prevista'`,
      );
      const vencidas = await c.query<PendenciasPainel["vencidas"][number]>(
        `SELECT t.id, p.razao_social AS parceiro, t.descricao, t.vencimento::text,
                (${HOJE} - t.vencimento) AS dias_atraso, t.valor_bruto::text, t.valor_a_definir
         FROM titulos t JOIN parceiros p ON p.id = t.parceiro_id
         WHERE t.natureza = 'pagar' AND t.situacao = 'prevista' AND t.vencimento < ${HOJE}
         ORDER BY t.vencimento LIMIT 5`,
      );
      const outros = await c.query<{ sem_doc: string; cat_pend: string }>(
        `SELECT
           (SELECT count(*) FROM parceiros p WHERE p.ativo AND p.cpf_cnpj IS NULL
              AND EXISTS (SELECT 1 FROM titulos t WHERE t.parceiro_id = p.id AND t.situacao = 'prevista')) AS sem_doc,
           (SELECT count(*) FROM categorias k WHERE k.ativa AND k.conta_contabil_id IS NULL
              AND EXISTS (SELECT 1 FROM titulos t WHERE t.categoria_id = k.id AND t.situacao = 'prevista')) AS cat_pend`,
      );
      const r = resumo.rows[0]!;
      return {
        a_pagar_7_dias: r.a_pagar,
        qtd_a_pagar_7_dias: Number(r.qtd_a_pagar),
        vencidas_qtd: Number(r.venc_qtd),
        vencidas_total: r.venc_total,
        vencidas: vencidas.rows,
        a_definir_qtd: Number(r.a_definir),
        sem_documento_qtd: Number(outros.rows[0]!.sem_doc),
        categorias_pendentes_qtd: Number(outros.rows[0]!.cat_pend),
      };
    }),
  );
