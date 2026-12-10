/**
 * Cadastros › Categorias (de-para com o plano de contas). Ler: todos os perfis
 * financeiros. Incluir/alterar: financeiro, contador e TI (D44; também no RLS).
 * Sem exclusão: categoria que não se usa mais é desativada.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { comPerfil } from "@/lib/middleware";
import { naoEncontrado } from "@/lib/server/erros";

export const TIPOS_CATEGORIA = [
  "receita",
  "despesa",
  "imposto",
  "transferencia",
  "investimento",
] as const;
export type TipoCategoria = (typeof TIPOS_CATEGORIA)[number];

export const ROTULO_TIPO: Record<TipoCategoria, string> = {
  receita: "Receita",
  despesa: "Despesa",
  imposto: "Imposto",
  transferencia: "Transferência",
  investimento: "Investimento",
};

export interface Categoria {
  id: string;
  nome: string;
  tipo: TipoCategoria;
  conta_contabil_id: string | null;
  conta: string | null;
  centro_custo_padrao_id: string | null;
  centro_custo: string | null;
  exige_documento_fiscal: boolean;
  ativa: boolean;
}

export const listarCategorias = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .handler(async ({ context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<Categoria>(
        `SELECT cat.id, cat.nome, cat.tipo, cat.conta_contabil_id,
                CASE WHEN cc.id IS NOT NULL THEN cc.codigo_reduzido || ' · ' || cc.descricao END AS conta,
                cat.centro_custo_padrao_id, ce.nome AS centro_custo,
                cat.exige_documento_fiscal, cat.ativa
         FROM categorias cat
         LEFT JOIN contas_contabeis cc ON cc.id = cat.conta_contabil_id
         LEFT JOIN centros_custo ce ON ce.id = cat.centro_custo_padrao_id
         ORDER BY cat.ativa DESC, cat.tipo, cat.nome`,
      );
      return rows;
    }),
  );

/** Contas analíticas ativas e centros de custo ativos, para os seletores do formulário. */
export const opcoesCategoria = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .handler(async ({ context }) =>
    context.banco(async (c) => {
      const contas = await c.query<{ id: string; rotulo: string }>(
        `SELECT id, codigo_reduzido || ' · ' || classificacao || ' · ' || descricao AS rotulo
         FROM contas_contabeis WHERE tipo = 'analitica' AND ativa ORDER BY classificacao`,
      );
      const centros = await c.query<{ id: string; rotulo: string }>(
        `SELECT id, codigo || ' · ' || nome AS rotulo FROM centros_custo WHERE ativo ORDER BY codigo`,
      );
      return { contas: contas.rows, centros: centros.rows };
    }),
  );

const uuidOuNulo = z
  .string()
  .uuid()
  .nullable()
  .or(z.literal("").transform(() => null));

const campos = z.object({
  id: z.string().uuid().optional(),
  nome: z.string().trim().min(2, "Informe o nome (mínimo 2 letras).").max(120),
  tipo: z.enum(TIPOS_CATEGORIA),
  conta_contabil_id: uuidOuNulo,
  centro_custo_padrao_id: uuidOuNulo,
  exige_documento_fiscal: z.boolean(),
  ativa: z.boolean(),
});

export const salvarCategoria = createServerFn({ method: "POST" })
  .middleware([comPerfil("categorias.editar")])
  .validator((d: unknown) => campos.parse(d))
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      const valores = [
        data.nome,
        data.tipo,
        data.conta_contabil_id,
        data.centro_custo_padrao_id,
        data.exige_documento_fiscal,
        data.ativa,
      ];
      if (!data.id) {
        const { rows } = await c.query<{ id: string }>(
          `INSERT INTO categorias (nome, tipo, conta_contabil_id, centro_custo_padrao_id,
                                   exige_documento_fiscal, ativa)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          valores,
        );
        return { id: rows[0]!.id };
      }
      const r = await c.query(
        `UPDATE categorias SET nome = $1, tipo = $2, conta_contabil_id = $3,
                centro_custo_padrao_id = $4, exige_documento_fiscal = $5, ativa = $6
         WHERE id = $7`,
        [...valores, data.id],
      );
      if (!r.rowCount) throw naoEncontrado();
      return { id: data.id };
    }),
  );
