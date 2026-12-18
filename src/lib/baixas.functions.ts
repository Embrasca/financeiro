/**
 * Contas bancárias e baixas (pagamento de uma conta).
 * Contas bancárias: ler = perfis financeiros; editar = financeiro (também no RLS).
 * Baixa: só financeiro; pagamento total, comprovante obrigatório, imutável (migração 0014).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { deBanco, deTexto, paraBanco } from "@/lib/dominio/dinheiro";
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
        /** Só no recebimento (conta a receber): quanto da conta está sendo quitado agora. Vazio = o saldo todo. */
        valor_principal: z.string().trim().max(20).default(""),
        retencoes: dinheiroOpcional.default(""),
        juros: dinheiroOpcional,
        multa: dinheiroOpcional,
        desconto: dinheiroOpcional,
        observacao: z
          .string()
          .trim()
          .max(300)
          .transform((v) => (v === "" ? null : v)),
        /** Obrigatório no pagamento; opcional no recebimento. */
        comprovante_anexo_id: z.string().uuid().nullable().default(null),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      const t = await c.query<{ natureza: string; valor_liquido: string; recebido: string }>(
        `SELECT natureza::text, valor_liquido::text, public.titulo_recebido(id)::text AS recebido
         FROM titulos WHERE id = $1`,
        [data.titulo_id],
      );
      const titulo = t.rows[0];
      if (!titulo) throw naoEncontrado();
      const recebendo = titulo.natureza === "receber";
      if (!recebendo && !data.comprovante_anexo_id) throw new ErroApp("Envie o comprovante.");
      let principal = titulo.valor_liquido;
      if (recebendo) {
        const saldo = deBanco(titulo.valor_liquido) - deBanco(titulo.recebido);
        if (data.valor_principal === "") principal = paraBanco(saldo);
        else {
          try {
            const v = deTexto(data.valor_principal);
            if (v <= 0) throw new Error();
            principal = paraBanco(v);
          } catch {
            throw new ErroApp("Valor recebido inválido. Use o formato 1.234,56.");
          }
        }
      }
      await c.query(
        `INSERT INTO baixas (id, titulo_id, data_efetiva, conta_bancaria_id, valor_principal,
                             retencoes, juros, multa, desconto, comprovante_anexo_id, observacao)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          data.id,
          data.titulo_id,
          data.data_efetiva,
          data.conta_bancaria_id,
          principal,
          recebendo ? data.retencoes : "0.00",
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

export interface BaixaLinha {
  id: string;
  data_efetiva: string;
  conta_bancaria: string;
  valor_principal: string;
  retencoes: string;
  valor_caixa: string;
  observacao: string | null;
  estornada: boolean;
  motivo_estorno: string | null;
}

/** Recebimentos de uma conta (inclui os estornados, para a trilha ficar visível). */
export const baixasDoTitulo = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .validator((d: unknown) => z.object({ titulo_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<BaixaLinha>(
        `SELECT b.id, b.data_efetiva::text, cb.nome AS conta_bancaria, b.valor_principal::text,
                b.retencoes::text, b.valor_caixa::text, b.observacao,
                (e.id IS NOT NULL) AS estornada, e.motivo AS motivo_estorno
         FROM baixas b
         JOIN contas_bancarias cb ON cb.id = b.conta_bancaria_id
         LEFT JOIN baixa_estornos e ON e.baixa_id = b.id
         WHERE b.titulo_id = $1 ORDER BY b.data_efetiva, b.criado_em`,
        [data.titulo_id],
      );
      return rows;
    }),
  );

export const estornarBaixa = createServerFn({ method: "POST" })
  .middleware([comPerfil("baixas.editar")])
  .validator((d: unknown) =>
    z
      .object({
        baixa_id: z.string().uuid(),
        motivo: z.string().trim().min(5, "Explique o motivo (mínimo 5 letras).").max(300),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      await c.query("INSERT INTO baixa_estornos (baixa_id, motivo) VALUES ($1, $2)", [
        data.baixa_id,
        data.motivo,
      ]);
      return { ok: true };
    }),
  );
