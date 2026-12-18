/** Modelos recorrentes: despesas (e receitas) que se repetem todo mês. Ler: financeiro; editar: financeiro. */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { deTexto, paraBanco } from "@/lib/dominio/dinheiro";
import { comPerfil } from "@/lib/middleware";
import { gerarRecorrentesPendentes } from "@/lib/recorrencia";
import { ErroApp, naoEncontrado } from "@/lib/server/erros";

export interface ModeloRecorrente {
  id: string;
  natureza: "pagar" | "receber";
  parceiro_id: string;
  parceiro: string;
  descricao: string;
  categoria_id: string;
  categoria: string;
  dia_vencimento: number;
  valor_bruto: string;
  valor_a_definir: boolean;
  data_inicio: string;
  data_fim: string | null;
  ativo: boolean;
  geradas: number;
}

export const listarModelosRecorrentes = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .handler(async ({ context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<ModeloRecorrente>(
        `SELECT m.id, m.natureza::text AS natureza, m.parceiro_id, p.razao_social AS parceiro,
                m.descricao, m.categoria_id, cat.nome AS categoria, m.dia_vencimento::int AS dia_vencimento,
                m.valor_bruto::text, m.valor_a_definir, m.data_inicio::text, m.data_fim::text, m.ativo,
                (SELECT count(*) FROM titulos t WHERE t.modelo_recorrente_id = m.id)::int AS geradas
         FROM modelos_recorrentes m
         JOIN parceiros p ON p.id = m.parceiro_id
         JOIN categorias cat ON cat.id = m.categoria_id
         WHERE m.vinculo IS NULL
         ORDER BY m.ativo DESC, lower(m.descricao)`,
      );
      return rows;
    }),
  );

const mes = z
  .string()
  .regex(/^\d{4}-\d{2}$/, "Informe o mês.")
  .transform((v) => `${v}-01`);

const campos = z.object({
  id: z.string().uuid().optional(),
  natureza: z.enum(["pagar", "receber"]),
  parceiro_id: z.string().uuid("Escolha o fornecedor ou cliente."),
  descricao: z.string().trim().min(2, "Informe a descrição.").max(200),
  categoria_id: z.string().uuid("Escolha a categoria."),
  dia_vencimento: z.coerce.number().int().min(1, "Dia de 1 a 31.").max(31, "Dia de 1 a 31."),
  valor: z.string().trim().max(30),
  valor_a_definir: z.boolean(),
  data_inicio: mes,
  data_fim: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .pipe(mes.nullable()),
  ativo: z.boolean(),
});

export const salvarModeloRecorrente = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) => campos.parse(d))
  .handler(async ({ data, context }) => {
    let valor = "0.00";
    if (!data.valor_a_definir) {
      try {
        const v = deTexto(data.valor);
        if (v <= 0) throw new Error();
        valor = paraBanco(v);
      } catch {
        throw new ErroApp("Informe o valor (ex.: 1.234,56) ou marque “a definir”.");
      }
    }
    if (data.data_fim && data.data_fim < data.data_inicio)
      throw new ErroApp("O fim não pode ser antes do início.");
    return context.banco(async (c) => {
      let id = data.id;
      if (!id) {
        const r = await c.query<{ id: string }>(
          `INSERT INTO modelos_recorrentes (natureza, parceiro_id, descricao, categoria_id, dia_vencimento,
                                            valor_bruto, valor_a_definir, data_inicio, data_fim, ativo)
           VALUES ($1::natureza_titulo,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
          [
            data.natureza,
            data.parceiro_id,
            data.descricao,
            data.categoria_id,
            data.dia_vencimento,
            valor,
            data.valor_a_definir,
            data.data_inicio,
            data.data_fim,
            data.ativo,
          ],
        );
        id = r.rows[0]!.id;
      } else {
        const r = await c.query(
          `UPDATE modelos_recorrentes SET parceiro_id=$2, descricao=$3, categoria_id=$4, dia_vencimento=$5,
                  valor_bruto=$6, valor_a_definir=$7, data_inicio=$8, data_fim=$9, ativo=$10
           WHERE id = $1`,
          [
            id,
            data.parceiro_id,
            data.descricao,
            data.categoria_id,
            data.dia_vencimento,
            valor,
            data.valor_a_definir,
            data.data_inicio,
            data.data_fim,
            data.ativo,
          ],
        );
        if (r.rowCount === 0) throw naoEncontrado();
      }
      const geradas = await gerarRecorrentesPendentes(c, context.usuario.perfis);
      return { id, geradas };
    });
  });

export const alternarModeloRecorrente = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) => z.object({ id: z.string().uuid(), ativo: z.boolean() }).parse(d))
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      const r = await c.query("UPDATE modelos_recorrentes SET ativo = $2 WHERE id = $1", [
        data.id,
        data.ativo,
      ]);
      if (r.rowCount === 0) throw naoEncontrado();
      const geradas = data.ativo ? await gerarRecorrentesPendentes(c, context.usuario.perfis) : 0;
      return { geradas };
    }),
  );

export const gerarRecorrentesAgora = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .handler(async ({ context }) =>
    context.banco(async (c) => ({
      geradas: await gerarRecorrentesPendentes(c, context.usuario.perfis),
    })),
  );

// ---------------- Equipe (modelos recorrentes com vínculo) ----------------
export const VINCULOS = ["pj", "clt", "juridico", "outro"] as const;
export type Vinculo = (typeof VINCULOS)[number];

export interface MembroEquipe {
  id: string;
  parceiro_id: string;
  pessoa: string;
  vinculo: Vinculo;
  funcao: string | null;
  descricao: string;
  categoria_id: string;
  categoria: string;
  dia_vencimento: number;
  valor_bruto: string;
  valor_a_definir: boolean;
  data_inicio: string;
  data_fim: string | null;
  ativo: boolean;
  contrato_id: string | null;
  contrato: string | null;
}

export const listarEquipe = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .handler(async ({ context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<MembroEquipe>(
        `SELECT m.id, m.parceiro_id, p.razao_social AS pessoa, m.vinculo, m.funcao, m.descricao,
                m.categoria_id, cat.nome AS categoria, m.dia_vencimento::int AS dia_vencimento,
                m.valor_bruto::text, m.valor_a_definir, m.data_inicio::text, m.data_fim::text, m.ativo,
                m.contrato_id, ct.nome AS contrato
         FROM modelos_recorrentes m
         JOIN parceiros p ON p.id = m.parceiro_id
         JOIN categorias cat ON cat.id = m.categoria_id
         LEFT JOIN contratos ct ON ct.id = m.contrato_id
         WHERE m.vinculo IS NOT NULL
         ORDER BY m.ativo DESC, m.vinculo, lower(p.razao_social)`,
      );
      return rows;
    }),
  );

const membroCampos = z.object({
  id: z.string().uuid().optional(),
  parceiro_id: z.string().uuid("Escolha a pessoa ou empresa."),
  vinculo: z.enum(VINCULOS),
  funcao: z
    .string()
    .trim()
    .max(120)
    .transform((v) => (v === "" ? null : v)),
  descricao: z.string().trim().min(2, "Informe a descrição da conta.").max(200),
  categoria_id: z.string().uuid("Escolha a categoria."),
  dia_vencimento: z.coerce.number().int().min(1, "Dia de 1 a 31.").max(31, "Dia de 1 a 31."),
  valor: z.string().trim().max(30),
  valor_a_definir: z.boolean(),
  data_inicio: mes,
  data_fim: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .pipe(mes.nullable()),
  contrato_id: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .pipe(z.string().uuid().nullable()),
  ativo: z.boolean(),
});

export const salvarMembroEquipe = createServerFn({ method: "POST" })
  .middleware([comPerfil("titulos.editar")])
  .validator((d: unknown) => membroCampos.parse(d))
  .handler(async ({ data, context }) => {
    let valor = "0.00";
    if (!data.valor_a_definir) {
      try {
        const v = deTexto(data.valor);
        if (v <= 0) throw new Error();
        valor = paraBanco(v);
      } catch {
        throw new ErroApp("Informe o valor mensal (ex.: 5.000,00) ou marque “a definir”.");
      }
    }
    if (data.data_fim && data.data_fim < data.data_inicio)
      throw new ErroApp("O fim não pode ser antes do início.");
    return context.banco(async (c) => {
      let id = data.id;
      if (!id) {
        const r = await c.query<{ id: string }>(
          `INSERT INTO modelos_recorrentes (natureza, parceiro_id, descricao, categoria_id, dia_vencimento,
                  valor_bruto, valor_a_definir, data_inicio, data_fim, ativo, vinculo, funcao, contrato_id)
           VALUES ('pagar',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
          [
            data.parceiro_id,
            data.descricao,
            data.categoria_id,
            data.dia_vencimento,
            valor,
            data.valor_a_definir,
            data.data_inicio,
            data.data_fim,
            data.ativo,
            data.vinculo,
            data.funcao,
            data.contrato_id,
          ],
        );
        id = r.rows[0]!.id;
      } else {
        const r = await c.query(
          `UPDATE modelos_recorrentes SET parceiro_id=$2, descricao=$3, categoria_id=$4, dia_vencimento=$5,
                  valor_bruto=$6, valor_a_definir=$7, data_inicio=$8, data_fim=$9, ativo=$10,
                  vinculo=$11, funcao=$12, contrato_id=$13
           WHERE id = $1 AND vinculo IS NOT NULL`,
          [
            id,
            data.parceiro_id,
            data.descricao,
            data.categoria_id,
            data.dia_vencimento,
            valor,
            data.valor_a_definir,
            data.data_inicio,
            data.data_fim,
            data.ativo,
            data.vinculo,
            data.funcao,
            data.contrato_id,
          ],
        );
        if (r.rowCount === 0) throw naoEncontrado();
      }
      const geradas = await gerarRecorrentesPendentes(c, context.usuario.perfis);
      return { id, geradas };
    });
  });
