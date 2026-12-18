/** Dívidas (impostos atrasados, bancos, fornecedores) e plano de parcelamento. Ler: financeiro; editar: financeiro. */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { deTexto, paraBanco } from "@/lib/dominio/dinheiro";
import { comPerfil } from "@/lib/middleware";
import { ErroApp, naoEncontrado } from "@/lib/server/erros";

export const TIPOS_DIVIDA = ["imposto", "banco", "fornecedor", "outro"] as const;

export interface Divida {
  id: string;
  nome: string;
  tipo: (typeof TIPOS_DIVIDA)[number];
  parceiro_id: string;
  credor: string;
  categoria_id: string;
  valor_total: string | null;
  ativa: boolean;
  observacao: string | null;
  parcelas_qtd: number;
  parcelas_pagas: number;
  parcelado_total: string;
  saldo_devedor: string;
}

export const listarDividas = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .handler(async ({ context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<Divida>(
        `SELECT d.id, d.nome, d.tipo, d.parceiro_id, p.razao_social AS credor, d.categoria_id,
                d.valor_total::text, d.ativa, d.observacao,
                r.parcelas_qtd, r.parcelas_pagas, r.parcelado_total::text, r.saldo_devedor::text
         FROM dividas d
         JOIN parceiros p ON p.id = d.parceiro_id
         JOIN dividas_resumo r ON r.id = d.id
         ORDER BY d.ativa DESC, d.tipo, lower(d.nome)`,
      );
      return rows;
    }),
  );

export interface ParcelaDivida {
  id: string;
  numero: number;
  vencimento: string;
  valor_bruto: string;
  situacao: "prevista" | "paga" | "cancelada";
}

export const parcelasDaDivida = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .validator((d: unknown) => z.object({ divida_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<ParcelaDivida>(
        `SELECT id, divida_parcela::int AS numero, vencimento::text, valor_bruto::text, situacao::text
         FROM titulos WHERE divida_id = $1 ORDER BY divida_parcela`,
        [data.divida_id],
      );
      return rows;
    }),
  );

const dividaCampos = z.object({
  id: z.string().uuid().optional(),
  nome: z.string().trim().min(2, "Informe o nome da dívida.").max(120),
  tipo: z.enum(TIPOS_DIVIDA),
  parceiro_id: z.string().uuid("Escolha o credor."),
  categoria_id: z.string().uuid("Escolha a categoria."),
  /** Vazio = valor total ainda a definir. */
  valor_total: z.string().trim().max(30),
  ativa: z.boolean(),
  observacao: z
    .string()
    .trim()
    .max(500)
    .transform((v) => (v === "" ? null : v)),
});

export const salvarDivida = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) => dividaCampos.parse(d))
  .handler(async ({ data, context }) => {
    let total: string | null = null;
    if (data.valor_total !== "") {
      try {
        const v = deTexto(data.valor_total);
        if (v <= 0) throw new Error();
        total = paraBanco(v);
      } catch {
        throw new ErroApp("Valor total inválido. Use o formato 1.234,56.");
      }
    }
    return context.banco(async (c) => {
      if (!data.id) {
        const r = await c.query<{ id: string }>(
          `INSERT INTO dividas (nome, tipo, parceiro_id, categoria_id, valor_total, ativa, observacao)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
          [
            data.nome,
            data.tipo,
            data.parceiro_id,
            data.categoria_id,
            total,
            data.ativa,
            data.observacao,
          ],
        );
        return { id: r.rows[0]!.id };
      }
      const r = await c.query(
        `UPDATE dividas SET nome=$2, tipo=$3, parceiro_id=$4, categoria_id=$5, valor_total=$6, ativa=$7, observacao=$8
         WHERE id = $1`,
        [
          data.id,
          data.nome,
          data.tipo,
          data.parceiro_id,
          data.categoria_id,
          total,
          data.ativa,
          data.observacao,
        ],
      );
      if (r.rowCount === 0) throw naoEncontrado();
      return { id: data.id };
    });
  });

export const gerarPlanoDivida = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) =>
    z
      .object({
        divida_id: z.string().uuid(),
        parcelas: z.coerce
          .number()
          .int()
          .min(1, "Mínimo 1 parcela.")
          .max(240, "Máximo 240 parcelas."),
        valor_parcela: z.string().trim().max(30),
        primeiro_vencimento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe o 1º vencimento."),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    let valor: string;
    try {
      const v = deTexto(data.valor_parcela);
      if (v <= 0) throw new Error();
      valor = paraBanco(v);
    } catch {
      throw new ErroApp("Valor da parcela inválido. Use o formato 1.234,56.");
    }
    return context.banco(async (c) => {
      const r = await c.query<{ n: number }>(
        "SELECT public.divida_gerar_parcelas($1, $2, $3, $4) AS n",
        [data.divida_id, data.parcelas, valor, data.primeiro_vencimento],
      );
      return { criadas: r.rows[0]!.n };
    });
  });
