import { describe, expect, it } from "vitest";
import { como, unico } from "./ajuda";

type Cliente = Parameters<Parameters<typeof como>[1]>[0];

async function contrato(c: Cliente) {
  const p = await c.query<{ id: string }>(
    `INSERT INTO parceiros (razao_social, papel) VALUES ($1, 'cliente') RETURNING id`,
    [`Cliente ${unico("c")}`],
  );
  const ct = await c.query<{ id: string }>(
    `INSERT INTO contratos (parceiro_id, nome, valor_total, valor_original, inicio) VALUES ($1, 'Contrato', 1000, 1000, '2026-01-01') RETURNING id`,
    [p.rows[0]!.id],
  );
  return ct.rows[0]!.id;
}
const valor = async (c: Cliente, id: string) =>
  Number(
    (
      await c.query<{ v: string }>("SELECT valor_total::text AS v FROM contratos WHERE id = $1", [
        id,
      ])
    ).rows[0]!.v,
  );

describe("valor do contrato com aditivos (0019)", () => {
  it("sem itens, o valor original é preservado e o aditivo assinado soma", async () => {
    await como(["financeiro"], async (c) => {
      const id = await contrato(c);
      const ad = (
        await c.query<{ id: string }>(
          `INSERT INTO contrato_aditivos (contrato_id, numero, descricao) VALUES ($1, 1, 'Aditivo') RETURNING id`,
          [id],
        )
      ).rows[0]!.id;
      await c.query(
        `INSERT INTO contrato_itens (contrato_id, nome, valor, aditivo_id) VALUES ($1, 'Novo', 190, $2)`,
        [id, ad],
      );
      await c.query("SELECT public.contrato_recalcular_valor($1)", [id]);
      expect(await valor(c, id)).toBe(1000); // aditivo ainda em negociação: não conta
      await c.query(
        `UPDATE contrato_aditivos SET situacao='assinado', data_assinatura='2026-06-01' WHERE id = $1`,
        [ad],
      );
      await c.query("SELECT public.contrato_recalcular_valor($1)", [id]);
      expect(await valor(c, id)).toBe(1190);
    });
  });

  it("ajuste de item original conta só a diferença", async () => {
    await como(["financeiro"], async (c) => {
      const id = await contrato(c);
      const item = (
        await c.query<{ id: string }>(
          `INSERT INTO contrato_itens (contrato_id, nome, valor) VALUES ($1, 'Item', 400) RETURNING id`,
          [id],
        )
      ).rows[0]!.id;
      const ad = (
        await c.query<{ id: string }>(
          `INSERT INTO contrato_aditivos (contrato_id, numero, descricao) VALUES ($1, 1, 'Aditivo') RETURNING id`,
          [id],
        )
      ).rows[0]!.id;
      await c.query(
        `INSERT INTO contrato_aditivo_ajustes (aditivo_id, item_id, valor_novo, valor_anterior) VALUES ($1, $2, 500, 400)`,
        [ad, item],
      );
      await c.query("UPDATE contrato_itens SET valor = 500 WHERE id = $1", [item]);
      await c.query(
        `UPDATE contrato_aditivos SET situacao='assinado', data_assinatura='2026-06-01' WHERE id = $1`,
        [ad],
      );
      await c.query("SELECT public.contrato_recalcular_valor($1)", [id]);
      expect(await valor(c, id)).toBe(1100);
    });
  });

  it("rubrica de custo pode pertencer a um aditivo do mesmo contrato", async () => {
    await como(["financeiro"], async (c) => {
      const id = await contrato(c);
      const ad = (
        await c.query<{ id: string }>(
          `INSERT INTO contrato_aditivos (contrato_id, numero, descricao) VALUES ($1, 1, 'Aditivo') RETURNING id`,
          [id],
        )
      ).rows[0]!.id;
      await c.query(
        `INSERT INTO contrato_custos (contrato_id, tipo, descricao, valor_previsto, aditivo_id) VALUES ($1, 'prestador', 'Prestador extra', 50, $2)`,
        [id, ad],
      );
    });
  });
});
