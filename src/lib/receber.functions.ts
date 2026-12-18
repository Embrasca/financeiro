/**
 * Contas a receber (títulos de natureza "receber"). Ler: perfis financeiros.
 * Incluir/alterar/cancelar/importar: financeiro (também no RLS).
 *
 * As medições dos contratos (origem "contrato") aparecem aqui, mas são geridas na página do
 * contrato (itens ligados, NF): nesta tela ficam só para consulta e recebimento.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { paraBanco, deTexto } from "@/lib/dominio/dinheiro";
import { normalizarNome, sugerirCategoria } from "@/lib/dominio/importacao-contas";
import { comPerfil } from "@/lib/middleware";
import { gerarRecorrentesPendentes } from "@/lib/recorrencia";
import { ErroApp, naoEncontrado } from "@/lib/server/erros";
import {
  competenciaDoVencimento,
  type OpcoesTitulo,
  type PreviaLinha,
  type Titulo,
} from "@/lib/titulos.functions";

const HOJE = "(now() AT TIME ZONE 'America/Sao_Paulo')::date";

export const listarTitulosReceber = createServerFn({ method: "GET" })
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
                coalesce(bx.principal, 0)::text AS valor_recebido, t.valor_liquido::text AS valor_liquido,
                t.contrato_id, t.contrato_custo_id, ct.nome AS contrato
         FROM titulos t
         LEFT JOIN contratos ct ON ct.id = t.contrato_id
         JOIN parceiros p ON p.id = t.parceiro_id
         JOIN categorias cat ON cat.id = t.categoria_id
         LEFT JOIN LATERAL (SELECT max(x.data_efetiva) AS data_efetiva, sum(x.valor_total) AS valor_total,
                                   sum(x.valor_principal) AS principal
                            FROM baixas_ativas x WHERE x.titulo_id = t.id) bx ON true
         WHERE t.natureza = 'receber'
         ORDER BY t.vencimento, lower(p.razao_social), t.descricao`,
      );
      return rows;
    }),
  );

export const opcoesTituloReceber = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .handler(async ({ context }) =>
    context.banco(async (c): Promise<OpcoesTitulo> => {
      const parceiros = await c.query<{ id: string; nome: string }>(
        `SELECT id, razao_social AS nome FROM parceiros
         WHERE ativo AND papel IN ('cliente', 'ambos') ORDER BY lower(razao_social)`,
      );
      const categorias = await c.query<{ id: string; nome: string; sem_conta: boolean }>(
        `SELECT id, nome, conta_contabil_id IS NULL AS sem_conta FROM categorias
         WHERE ativa AND tipo = 'receita' ORDER BY lower(nome)`,
      );
      const centros = await c.query<{ id: string; rotulo: string }>(
        `SELECT id, codigo || ' · ' || nome AS rotulo FROM centros_custo WHERE ativo ORDER BY codigo`,
      );
      return {
        parceiros: parceiros.rows,
        categorias: categorias.rows,
        centros: centros.rows,
        contratos: [],
      };
    }),
  );

const uuidOuNulo = z
  .string()
  .uuid()
  .nullable()
  .or(z.literal("").transform(() => null));
const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe uma data válida.");

const campos = z.object({
  id: z.string().uuid().optional(),
  parceiro_id: z.string().uuid("Escolha o cliente."),
  descricao: z.string().trim().min(2, "Informe a descrição.").max(200),
  numero_documento: z
    .string()
    .trim()
    .max(60)
    .transform((v) => (v === "" ? null : v)),
  categoria_id: z.string().uuid("Escolha a categoria."),
  centro_custo_id: uuidOuNulo,
  vencimento: dataIso,
  valor: z.string().trim().max(30),
  valor_a_definir: z.boolean(),
});

function valorDoFormulario(valor: string, aDefinir: boolean): string {
  if (aDefinir) return "0.00";
  let c: number;
  try {
    c = deTexto(valor);
  } catch {
    throw new ErroApp("Valor inválido. Use o formato 1.234,56.");
  }
  if (c <= 0)
    throw new ErroApp("O valor precisa ser maior que zero (ou marque “valor a definir”).");
  return paraBanco(c);
}

export const salvarTituloReceber = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) => campos.parse(d))
  .handler(async ({ data, context }) => {
    const valor = valorDoFormulario(data.valor, data.valor_a_definir);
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
      ];
      if (!data.id) {
        const { rows } = await c.query<{ id: string }>(
          `INSERT INTO titulos (natureza, parceiro_id, descricao, numero_documento, categoria_id,
                                centro_custo_id, competencia, vencimento, valor_bruto, valor_a_definir)
           VALUES ('receber', $1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
          v,
        );
        return { id: rows[0]!.id };
      }
      const r = await c.query(
        `UPDATE titulos SET parceiro_id = $1, descricao = $2, numero_documento = $3,
                categoria_id = $4, centro_custo_id = $5, competencia = $6, vencimento = $7,
                valor_bruto = $8, valor_a_definir = $9
         WHERE id = $10 AND natureza = 'receber' AND origem <> 'contrato'`,
        [...v, data.id],
      );
      if (!r.rowCount)
        throw new ErroApp(
          "Esta conta não pode ser alterada aqui (medição de contrato ou inexistente).",
        );
      return { id: data.id };
    });
  });

export const cancelarTituloReceber = createServerFn({ method: "POST" })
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
         WHERE id = $1 AND natureza = 'receber' AND origem <> 'contrato'`,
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

export const previaImportacaoReceber = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) => z.object({ linhas: z.array(linhaPrevia).min(1).max(400) }).parse(d))
  .handler(async ({ data, context }) =>
    context.banco(async (c): Promise<PreviaLinha[]> => {
      const parceiros = await c.query<{ id: string; nome: string; fantasia: string | null }>(
        `SELECT id, razao_social AS nome, nome_fantasia AS fantasia FROM parceiros
         WHERE ativo AND papel IN ('cliente', 'ambos')`,
      );
      const porNome = new Map<string, string>();
      for (const p of parceiros.rows) {
        porNome.set(normalizarNome(p.nome), p.id);
        if (p.fantasia) porNome.set(normalizarNome(p.fantasia), p.id);
      }
      const categorias = await c.query<{ id: string; nome: string }>(
        `SELECT id, nome FROM categorias WHERE ativa AND tipo = 'receita'`,
      );
      const resultado: PreviaLinha[] = [];
      for (const l of data.linhas) {
        const existe = await c.query(
          `SELECT 1 FROM titulos WHERE natureza = 'receber' AND situacao <> 'cancelada'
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
    message: "Cada linha precisa de um cliente.",
  });

export const importarTitulosReceber = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) => z.object({ linhas: z.array(linhaImportar).min(1).max(400) }).parse(d))
  .handler(async ({ data, context }) => {
    const prontas = data.linhas.map((l) => ({
      ...l,
      competencia: competenciaDoVencimento(l.vencimento),
    }));
    return context.banco(async (c) => {
      const novos = new Map<string, string>();
      let parceirosNovos = 0;
      for (const l of prontas) {
        if (!l.parceiro_novo) continue;
        const chave = normalizarNome(l.parceiro_novo);
        if (novos.has(chave)) continue;
        const { rows } = await c.query<{ id: string }>(
          `INSERT INTO parceiros (razao_social, papel) VALUES ($1, 'cliente') RETURNING id`,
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
           VALUES ('receber', $1, $2, $3, $4, $5, $6, $7, 'importacao')`,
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
