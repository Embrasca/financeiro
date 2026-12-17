/**
 * Contas bancárias e baixas (pagamento de uma conta).
 * Contas bancárias: ler = perfis financeiros; editar = financeiro (também no RLS).
 * Baixa: só financeiro; pagamento total, comprovante obrigatório, imutável (migração 0014).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { deTexto, paraBanco } from "@/lib/dominio/dinheiro";
import { comPerfil } from "@/lib/middleware";
import { ErroApp, naoEncontrado } from "@/lib/server/erros";

export const TIPOS_CONTA_BANCARIA = ["corrente", "aplicacao", "caixa"] as const;
export type TipoContaBancaria = (typeof TIPOS_CONTA_BANCARIA)[number];
export const ROTULO_TIPO_CONTA: Record<TipoContaBancaria, string> = {
  corrente: "Conta corrente",
  aplicacao: "Aplicação",
  caixa: "Caixa",
};

export interface ContaBancaria {
  id: string;
  nome: string;
  banco: string;
  agencia: string | null;
  conta: string | null;
  tipo: TipoContaBancaria;
  saldo_inicial: string;
  data_corte: string;
  ativa: boolean;
  conta_contabil_id: string | null;
}

export const listarContasBancarias = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .handler(async ({ context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<ContaBancaria>(
        `SELECT id, nome, banco, agencia, conta, tipo::text AS tipo, saldo_inicial::text,
                data_corte::text, ativa, conta_contabil_id
         FROM contas_bancarias ORDER BY ativa DESC, lower(nome)`,
      );
      return rows;
    }),
  );

const textoOuNulo = z
  .string()
  .trim()
  .max(40)
  .transform((v) => (v === "" ? null : v));

const campos = z.object({
  id: z.string().uuid().optional(),
  nome: z.string().trim().min(2, "Informe o nome (mínimo 2 letras).").max(80),
  banco: z.string().trim().min(2, "Informe o banco.").max(80),
  agencia: textoOuNulo,
  conta: textoOuNulo,
  tipo: z.enum(TIPOS_CONTA_BANCARIA),
  saldo_inicial: z.string().trim(),
  data_corte: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data do saldo inicial."),
  ativa: z.boolean(),
});

export const salvarContaBancaria = createServerFn({ method: "POST" })
  .middleware([comPerfil("contas_bancarias.editar")])
  .validator((d: unknown) => campos.parse(d))
  .handler(async ({ data, context }) => {
    let saldo: string;
    try {
      saldo = paraBanco(data.saldo_inicial === "" ? 0 : deTexto(data.saldo_inicial));
    } catch {
      throw new ErroApp("Saldo inicial inválido. Use o formato 1.234,56.");
    }
    return context.banco(async (c) => {
      const valores = [
        data.nome,
        data.banco,
        data.agencia,
        data.conta,
        data.tipo,
        saldo,
        data.data_corte,
        data.ativa,
      ];
      if (!data.id) {
        const { rows } = await c.query<{ id: string }>(
          `INSERT INTO contas_bancarias (nome, banco, agencia, conta, tipo, saldo_inicial, data_corte, ativa)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
          valores,
        );
        return { id: rows[0]!.id };
      }
      const r = await c.query(
        `UPDATE contas_bancarias SET nome=$1, banco=$2, agencia=$3, conta=$4, tipo=$5,
                saldo_inicial=$6, data_corte=$7, ativa=$8 WHERE id = $9`,
        [...valores, data.id],
      );
      if (!r.rowCount) throw naoEncontrado();
      return { id: data.id };
    });
  });

/** Contas bancárias ativas para escolher na baixa. */
export const opcoesBaixa = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .handler(async ({ context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<{ id: string; nome: string }>(
        "SELECT id, nome FROM contas_bancarias WHERE ativa ORDER BY lower(nome)",
      );
      return rows;
    }),
  );

const dinheiroOpcional = z
  .string()
  .trim()
  .max(20)
  .transform((v) => {
    if (v === "") return "0.00";
    try {
      const c = deTexto(v);
      if (c < 0) throw new Error();
      return paraBanco(c);
    } catch {
      throw new ErroApp("Valor inválido. Use o formato 1.234,56.");
    }
  });

export const registrarBaixa = createServerFn({ method: "POST" })
  .middleware([comPerfil("baixas.editar")])
  .validator((d: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        titulo_id: z.string().uuid(),
        data_efetiva: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data do pagamento."),
        conta_bancaria_id: z.string().uuid("Escolha a conta bancária."),
        juros: dinheiroOpcional,
        multa: dinheiroOpcional,
        desconto: dinheiroOpcional,
        observacao: z
          .string()
          .trim()
          .max(300)
          .transform((v) => (v === "" ? null : v)),
        comprovante_anexo_id: z.string().uuid("Envie o comprovante."),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      const t = await c.query<{ valor_liquido: string }>(
        "SELECT valor_liquido::text FROM titulos WHERE id = $1",
        [data.titulo_id],
      );
      if (!t.rows[0]) throw naoEncontrado();
      await c.query(
        `INSERT INTO baixas (id, titulo_id, data_efetiva, conta_bancaria_id, valor_principal,
                             juros, multa, desconto, comprovante_anexo_id, observacao)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          data.id,
          data.titulo_id,
          data.data_efetiva,
          data.conta_bancaria_id,
          t.rows[0].valor_liquido,
          data.juros,
          data.multa,
          data.desconto,
          data.comprovante_anexo_id,
          data.observacao,
        ],
      );
      return { id: data.id };
    }),
  );
