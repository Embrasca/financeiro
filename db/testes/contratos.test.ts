import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { como, dono, falhaCom, unico } from "./ajuda";

const VIOLA_CHECK = "23514";
const SEM_PERMISSAO = "42501";
type Cliente = Parameters<Parameters<typeof como>[1]>[0];

async function cliente(c: Cliente) {
  const p = await c.query<{ id: string }>(
    `INSERT INTO parceiros (razao_social, papel) VALUES ($1, 'cliente') RETURNING id`,
    [`Cliente ${unico("c")}`],
  );
  return p.rows[0]!.id;
}
const novoContrato = (c: Cliente, parceiro: string, extra = "") =>
  c.query<{ id: string }>(
    `INSERT INTO contratos (parceiro_id, nome, valor_total, inicio ${extra ? "," + extra.split("=")[0] : ""})
     VALUES ($1, 'Contrato de teste', 120000, '2026-01-01' ${extra ? "," + extra.split("=")[1] : ""}) RETURNING id`,
    [parceiro],
  );

describe("contratos (0016)", () => {
  it("financeiro cadastra contrato, rubrica de custo e liga contas ao contrato", async () => {
    const r = await como(["financeiro"], async (c) => {
      const cli = await cliente(c);
      const contrato = (await novoContrato(c, cli)).rows[0]!.id;
      const custo = await c.query<{ id: string }>(
        `INSERT INTO contrato_custos (contrato_id, tipo, descricao, valor_previsto, rateio)
         VALUES ($1, 'overhead', 'Rateio administrativo', 12000, true) RETURNING id`,
        [contrato],
      );
      const forn = await c.query<{ id: string }>(
        `INSERT INTO parceiros (razao_social, papel) VALUES ($1, 'fornecedor') RETURNING id`,
        [`Forn ${unico("f")}`],
      );
      const cat = await c.query<{ id: string }>(
        `INSERT INTO categorias (nome, tipo) VALUES ($1, 'receita') RETURNING id`,
        [`Cat ${unico("k")}`],
      );
      const parcela = await c.query<{ id: string }>(
        `INSERT INTO titulos (natureza, parceiro_id, descricao, categoria_id, competencia, vencimento,
                              valor_bruto, contrato_id, valor_planejado, vencimento_planejado, origem)
         VALUES ('receber', $1, 'Parcela 1/10', $2, '2026-12-01', '2026-12-10', 12000, $3, 12000, '2026-12-10', 'contrato')
         RETURNING id`,
        [cli, cat.rows[0]!.id, contrato],
      );
      const pagar = await c.query<{ id: string }>(
        `INSERT INTO titulos (natureza, parceiro_id, descricao, categoria_id, competencia, vencimento,
                              valor_bruto, contrato_id, contrato_custo_id)
         VALUES ('pagar', $1, 'Prestador do contrato', $2, '2026-12-01', '2026-12-15', 500, $3, $4) RETURNING id`,
        [forn.rows[0]!.id, cat.rows[0]!.id, contrato, custo.rows[0]!.id],
      );
      return { contrato, parcela: parcela.rows[0]!.id, pagar: pagar.rows[0]!.id };
    });
    const { rows } = await dono().query(
      "SELECT count(*)::int AS n FROM titulos WHERE contrato_id = $1",
      [r.contrato],
    );
    expect(rows[0].n).toBe(2);
  });

  it("recusa vigência invertida, valor zero e rubrica de outro contrato", async () => {
    await falhaCom(
      como(["financeiro"], async (c) => {
        const cli = await cliente(c);
        await c.query(
          `INSERT INTO contratos (parceiro_id, nome, valor_total, inicio, fim)
           VALUES ($1, 'Vigência errada', 100, '2026-05-01', '2026-01-01')`,
          [cli],
        );
      }),
      VIOLA_CHECK,
    );
    await falhaCom(
      como(["financeiro"], async (c) => {
        const cli = await cliente(c);
        await c.query(
          `INSERT INTO contratos (parceiro_id, nome, valor_total, inicio) VALUES ($1, 'Zero', 0, '2026-01-01')`,
          [cli],
        );
      }),
      VIOLA_CHECK,
    );
    await falhaCom(
      como(["financeiro"], async (c) => {
        const cli = await cliente(c);
        const a = (await novoContrato(c, cli)).rows[0]!.id;
        const b = (await novoContrato(c, cli)).rows[0]!.id;
        const custo = await c.query<{ id: string }>(
          `INSERT INTO contrato_custos (contrato_id, tipo, descricao, valor_previsto)
           VALUES ($1, 'direto', 'Software', 100) RETURNING id`,
          [a],
        );
        const forn = await c.query<{ id: string }>(
          `INSERT INTO parceiros (razao_social, papel) VALUES ($1, 'fornecedor') RETURNING id`,
          [`Forn ${unico("g")}`],
        );
        const cat = await c.query<{ id: string }>(
          `INSERT INTO categorias (nome, tipo) VALUES ($1, 'despesa') RETURNING id`,
          [`Cat ${unico("m")}`],
        );
        await c.query(
          `INSERT INTO titulos (natureza, parceiro_id, descricao, categoria_id, competencia, vencimento,
                                valor_bruto, contrato_id, contrato_custo_id)
           VALUES ('pagar', $1, 'Errada', $2, '2026-12-01', '2026-12-15', 10, $3, $4)`,
          [forn.rows[0]!.id, cat.rows[0]!.id, b, custo.rows[0]!.id],
        );
      }),
      VIOLA_CHECK,
    );
  });

  it("só o financeiro cadastra; contrato não se exclui", async () => {
    const cli = await como(["financeiro"], (c) => cliente(c));
    await falhaCom(
      como(["contador"], (c) => novoContrato(c, cli)),
      SEM_PERMISSAO,
    );
    const id = await como(["financeiro"], async (c) => (await novoContrato(c, cli)).rows[0]!.id);
    await falhaCom(
      como(["financeiro"], (c) => c.query("DELETE FROM contratos WHERE id = $1", [id])),
      SEM_PERMISSAO,
    );
    expect(randomUUID()).toBeTruthy();
  });

  it("anexo do contrato é aceito pelo banco (entidade 'contrato')", async () => {
    const pasta = await dono().query<{ id: string }>(
      `INSERT INTO pastas_sharepoint (caminho, graph_item_id) VALUES ($1, 'g') RETURNING id`,
      [`teste/${unico("p")}`],
    );
    await como(["financeiro"], (c) =>
      c.query(
        `INSERT INTO anexos (entidade, entidade_id, tipo_documento, pasta_id, graph_item_id,
                             nome_original, nome_armazenado, tamanho, sha256, mime)
         VALUES ('contrato', $1, 'CONTRATO', $2, $3, 'c.pdf', 'c.pdf', 10, $4, 'application/pdf')`,
        [randomUUID(), pasta.rows[0]!.id, `g-${randomUUID()}`, "b".repeat(64)],
      ),
    );
  });
});
