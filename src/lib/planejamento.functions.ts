/**
 * Planejamento: planos (reserva, compras, projetos) com fontes do dinheiro, e carteira de
 * aplicações. Ler e alterar: Financeiro e Aprovador (também no RLS, migração 0024).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { deTexto, paraBanco } from "@/lib/dominio/dinheiro";
import { comPerfil } from "@/lib/middleware";
import { ErroApp, naoEncontrado } from "@/lib/server/erros";

const dinheiro = (rotulo: string) =>
  z
    .string()
    .trim()
    .max(30)
    .transform((v, ctx) => {
      try {
        const c = deTexto(v);
        if (c <= 0) throw new Error();
        return paraBanco(c);
      } catch {
        ctx.addIssue({ code: "custom", message: `${rotulo}: use o formato 1.234,56.` });
        return z.NEVER;
      }
    });
const data = (rotulo: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `Informe ${rotulo}.`);
const textoOpc = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v));

// ---------------- Planos ----------------
export const TIPOS_PLANO = ["reserva", "compra", "projeto", "outro"] as const;
export const ORIGENS_FONTE = [
  "caixa",
  "aplicacao",
  "receita_prevista",
  "financiamento",
  "outro",
] as const;

export interface FontePlano {
  id: string;
  origem: (typeof ORIGENS_FONTE)[number];
  descricao: string;
  valor: string;
  data_prevista: string | null;
  aplicacao_id: string | null;
  ativa: boolean;
}
export interface Plano {
  id: string;
  nome: string;
  tipo: (typeof TIPOS_PLANO)[number];
  valor_alvo: string;
  data_alvo: string;
  prioridade: "alta" | "media" | "baixa";
  situacao: "planejado" | "em_andamento" | "concluido" | "cancelado";
  observacao: string | null;
  fontes: FontePlano[];
}

export const listarPlanos = createServerFn({ method: "GET" })
  .middleware([comPerfil("planejamento.gerenciar")])
  .handler(async ({ context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<Plano>(
        `SELECT p.id, p.nome, p.tipo, p.valor_alvo::text, p.data_alvo::text, p.prioridade, p.situacao,
                p.observacao,
                coalesce((SELECT json_agg(json_build_object(
                            'id', f.id, 'origem', f.origem, 'descricao', f.descricao, 'valor', f.valor::text,
                            'data_prevista', f.data_prevista::text, 'aplicacao_id', f.aplicacao_id, 'ativa', f.ativa)
                          ORDER BY f.criado_em)
                          FROM plano_fontes f WHERE f.plano_id = p.id), '[]'::json) AS fontes
         FROM planos p ORDER BY p.data_alvo, lower(p.nome)`,
      );
      return rows;
    }),
  );

const planoCampos = z.object({
  id: z.string().uuid().optional(),
  nome: z.string().trim().min(2, "Informe o nome do plano.").max(120),
  tipo: z.enum(TIPOS_PLANO),
  valor_alvo: dinheiro("Valor"),
  data_alvo: data("a data alvo"),
  prioridade: z.enum(["alta", "media", "baixa"]),
  situacao: z.enum(["planejado", "em_andamento", "concluido", "cancelado"]),
  observacao: textoOpc(500),
});

export const salvarPlano = createServerFn({ method: "POST" })
  .middleware([comPerfil("planejamento.gerenciar")])
  .validator((d: unknown) => planoCampos.parse(d))
  .handler(async ({ data: d, context }) =>
    context.banco(async (c) => {
      const v = [d.nome, d.tipo, d.valor_alvo, d.data_alvo, d.prioridade, d.situacao, d.observacao];
      if (!d.id) {
        const r = await c.query<{ id: string }>(
          `INSERT INTO planos (nome, tipo, valor_alvo, data_alvo, prioridade, situacao, observacao)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
          v,
        );
        return { id: r.rows[0]!.id };
      }
      const r = await c.query(
        `UPDATE planos SET nome=$2, tipo=$3, valor_alvo=$4, data_alvo=$5, prioridade=$6, situacao=$7, observacao=$8
         WHERE id = $1`,
        [d.id, ...v],
      );
      if (r.rowCount === 0) throw naoEncontrado();
      return { id: d.id };
    }),
  );

const fonteCampos = z.object({
  id: z.string().uuid().optional(),
  plano_id: z.string().uuid(),
  origem: z.enum(ORIGENS_FONTE),
  descricao: z.string().trim().min(2, "Descreva a fonte.").max(200),
  valor: dinheiro("Valor"),
  data_prevista: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .pipe(data("a data").nullable()),
  aplicacao_id: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .pipe(z.string().uuid().nullable()),
  ativa: z.boolean().default(true),
});

export const salvarFontePlano = createServerFn({ method: "POST" })
  .middleware([comPerfil("planejamento.gerenciar")])
  .validator((d: unknown) => fonteCampos.parse(d))
  .handler(async ({ data: d, context }) => {
    if (d.origem === "aplicacao" && !d.aplicacao_id) throw new ErroApp("Escolha a aplicação.");
    const aplic = d.origem === "aplicacao" ? d.aplicacao_id : null;
    return context.banco(async (c) => {
      if (!d.id) {
        await c.query(
          `INSERT INTO plano_fontes (plano_id, origem, descricao, valor, data_prevista, aplicacao_id, ativa)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [d.plano_id, d.origem, d.descricao, d.valor, d.data_prevista, aplic, d.ativa],
        );
      } else {
        const r = await c.query(
          `UPDATE plano_fontes SET origem=$3, descricao=$4, valor=$5, data_prevista=$6, aplicacao_id=$7, ativa=$8
           WHERE id = $1 AND plano_id = $2`,
          [d.id, d.plano_id, d.origem, d.descricao, d.valor, d.data_prevista, aplic, d.ativa],
        );
        if (r.rowCount === 0) throw naoEncontrado();
      }
      return { ok: true };
    });
  });

// ---------------- Aplicações ----------------
export const TIPOS_APLICACAO = ["renda_fixa", "fundo", "conta_remunerada", "outro"] as const;

export interface Aplicacao {
  id: string;
  nome: string;
  tipo: (typeof TIPOS_APLICACAO)[number];
  instituicao: string | null;
  vencimento: string | null;
  ativa: boolean;
  observacao: string | null;
  investido: string;
  valor_atual: string;
  saldo_em: string | null;
}

export const listarAplicacoes = createServerFn({ method: "GET" })
  .middleware([comPerfil("planejamento.gerenciar")])
  .handler(async ({ context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<Aplicacao>(
        `SELECT a.id, a.nome, a.tipo, a.instituicao, a.vencimento::text, a.ativa, a.observacao,
                r.investido::text, r.valor_atual::text, r.saldo_em::text
         FROM aplicacoes a JOIN aplicacoes_resumo r ON r.id = a.id
         ORDER BY a.ativa DESC, lower(a.nome)`,
      );
      return rows;
    }),
  );

export interface Movimento {
  id: string;
  data: string;
  tipo: "aporte" | "resgate" | "saldo";
  valor: string;
  observacao: string | null;
}

export const movimentosDaAplicacao = createServerFn({ method: "GET" })
  .middleware([comPerfil("planejamento.gerenciar")])
  .validator((d: unknown) => z.object({ aplicacao_id: z.string().uuid() }).parse(d))
  .handler(async ({ data: d, context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<Movimento>(
        `SELECT id, data::text, tipo, valor::text, observacao FROM aplicacao_movimentos
         WHERE aplicacao_id = $1 ORDER BY data DESC, criado_em DESC`,
        [d.aplicacao_id],
      );
      return rows;
    }),
  );

const aplicacaoCampos = z.object({
  id: z.string().uuid().optional(),
  nome: z.string().trim().min(2, "Informe o nome da aplicação.").max(120),
  tipo: z.enum(TIPOS_APLICACAO),
  instituicao: textoOpc(120),
  vencimento: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .pipe(data("o vencimento").nullable()),
  ativa: z.boolean(),
  observacao: textoOpc(500),
  /** Só ao criar: primeiro aporte. */
  valor_inicial: z.string().trim().max(30).default(""),
  data_inicial: z.string().trim().default(""),
});

export const salvarAplicacao = createServerFn({ method: "POST" })
  .middleware([comPerfil("planejamento.gerenciar")])
  .validator((d: unknown) => aplicacaoCampos.parse(d))
  .handler(async ({ data: d, context }) =>
    context.banco(async (c) => {
      if (d.id) {
        const r = await c.query(
          `UPDATE aplicacoes SET nome=$2, tipo=$3, instituicao=$4, vencimento=$5, ativa=$6, observacao=$7 WHERE id=$1`,
          [d.id, d.nome, d.tipo, d.instituicao, d.vencimento, d.ativa, d.observacao],
        );
        if (r.rowCount === 0) throw naoEncontrado();
        return { id: d.id };
      }
      let valor: string;
      try {
        const v = deTexto(d.valor_inicial);
        if (v <= 0) throw new Error();
        valor = paraBanco(v);
      } catch {
        throw new ErroApp("Informe o valor aplicado (ex.: 10.000,00).");
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d.data_inicial))
        throw new ErroApp("Informe a data da aplicação.");
      const r = await c.query<{ id: string }>(
        `INSERT INTO aplicacoes (nome, tipo, instituicao, vencimento, ativa, observacao)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [d.nome, d.tipo, d.instituicao, d.vencimento, d.ativa, d.observacao],
      );
      await c.query(
        `INSERT INTO aplicacao_movimentos (aplicacao_id, data, tipo, valor, observacao)
         VALUES ($1,$2,'aporte',$3,'Aplicação inicial')`,
        [r.rows[0]!.id, d.data_inicial, valor],
      );
      return { id: r.rows[0]!.id };
    }),
  );

export const lancarMovimento = createServerFn({ method: "POST" })
  .middleware([comPerfil("planejamento.gerenciar")])
  .validator((d: unknown) =>
    z
      .object({
        aplicacao_id: z.string().uuid(),
        data: data("a data"),
        tipo: z.enum(["aporte", "resgate", "saldo"]),
        valor: z.string().trim().max(30),
        observacao: textoOpc(300),
      })
      .parse(d),
  )
  .handler(async ({ data: d, context }) => {
    let valor: string;
    try {
      const v = deTexto(d.valor);
      if (v < 0 || (v === 0 && d.tipo !== "saldo")) throw new Error();
      valor = paraBanco(v);
    } catch {
      throw new ErroApp("Valor inválido. Use o formato 1.234,56.");
    }
    return context.banco(async (c) => {
      await c.query(
        `INSERT INTO aplicacao_movimentos (aplicacao_id, data, tipo, valor, observacao) VALUES ($1,$2,$3,$4,$5)`,
        [d.aplicacao_id, d.data, d.tipo, valor, d.observacao],
      );
      return { ok: true };
    });
  });
