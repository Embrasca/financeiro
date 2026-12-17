import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { como, dono, falhaCom, unico } from "./ajuda";

type Cliente = Parameters<Parameters<typeof como>[1]>[0];
const VIOLA_CHECK = "23514";

async function base(c: Cliente) {
  const p = await c.query<{ id: string }>(
    `INSERT INTO parceiros (razao_social, papel) VALUES ($1, 'cliente') RETURNING id`,
    [`Cliente ${unico("c")}`],
  );
  const contrato = async () =>
    (
      await c.query<{ id: string }>(
        `INSERT INTO contratos (parceiro_id, nome, valor_total, inicio, fim) VALUES ($1, 'Contrato', 1000, '2026-01-01', '2026-12-31') RETURNING id`,
        [p.rows[0]!.id],
      )
    ).rows[0]!.id;
  return { contrato: await contrato(), outro: await contrato() };
}
const aditivo = (c: Cliente, contrato: string, numero = 1) =>
  c.query<{ id: string }>(
    `INSERT INTO contrato_aditivos (contrato_id, numero, descricao) VALUES ($1, $2, 'Prorrogação') RETURNING id`,
    [contrato, numero],
  );

describe("aditivos de contrato (0018)", () => {
  it("cria aditivo, item novo do aditivo e ajuste de item existente", async () => {
    await como(["financeiro"], async (c) => {
      const b = await base(c);
      const ad = (await aditivo(c, b.contrato)).rows[0]!.id;
      const item = await c.query<{ id: string }>(
        `INSERT INTO contrato_itens (contrato_id, nome, valor) VALUES ($1, 'Original', 500) RETURNING id`,
        [b.contrato],
      );
      await c.query(
        `INSERT INTO contrato_itens (contrato_id, nome, valor, aditivo_id) VALUES ($1, 'Novo', 200, $2)`,
        [b.contrato, ad],
      );
      await c.query(
        `INSERT INTO contrato_aditivo_ajustes (aditivo_id, item_id, valor_novo) VALUES ($1, $2, 600)`,
        [ad, item.rows[0]!.id],
      );
      await c.query(
        `UPDATE contrato_aditivos SET situacao='assinado', data_assinatura='2026-06-01', novo_fim='2027-06-30', fim_anterior='2026-12-31' WHERE id = $1`,
        [ad],
      );
    });
  });

  it("aditivo assinado não pode mais ser alterado", async () => {
    await como(["financeiro"], async (c) => {
      const b = await base(c);
      const ad = (await aditivo(c, b.contrato)).rows[0]!.id;
      await c.query(
        `UPDATE contrato_aditivos SET situacao='assinado', data_assinatura='2026-06-01' WHERE id = $1`,
        [ad],
      );
      await falhaCom(
        c.query(`UPDATE contrato_aditivos SET descricao='Outra coisa' WHERE id = $1`, [ad]),
        "EMB13",
      );
    });
  });

  it("assinado exige data de assinatura", async () => {
    await como(["financeiro"], async (c) => {
      const b = await base(c);
      const ad = (await aditivo(c, b.contrato)).rows[0]!.id;
      await falhaCom(
        c.query(`UPDATE contrato_aditivos SET situacao='assinado' WHERE id = $1`, [ad]),
        VIOLA_CHECK,
      );
    });
  });

  it("rejeita número repetido no mesmo contrato", async () => {
    await como(["financeiro"], async (c) => {
      const b = await base(c);
      await aditivo(c, b.contrato, 1);
      await falhaCom(aditivo(c, b.contrato, 1), "23505");
    });
  });

  it("rejeita ajuste de item de outro contrato", async () => {
    await como(["financeiro"], async (c) => {
      const b = await base(c);
      const ad = (await aditivo(c, b.contrato)).rows[0]!.id;
      const itemOutro = await c.query<{ id: string }>(
        `INSERT INTO contrato_itens (contrato_id, nome, valor) VALUES ($1, 'Outro', 10) RETURNING id`,
        [b.outro],
      );
      await falhaCom(
        c.query(
          `INSERT INTO contrato_aditivo_ajustes (aditivo_id, item_id, valor_novo) VALUES ($1, $2, 5)`,
          [ad, itemOutro.rows[0]!.id],
        ),
        VIOLA_CHECK,
      );
    });
  });

  it("rejeita ajuste que não muda nada", async () => {
    await como(["financeiro"], async (c) => {
      const b = await base(c);
      const ad = (await aditivo(c, b.contrato)).rows[0]!.id;
      const item = await c.query<{ id: string }>(
        `INSERT INTO contrato_itens (contrato_id, nome, valor) VALUES ($1, 'Item', 10) RETURNING id`,
        [b.contrato],
      );
      await falhaCom(
        c.query(`INSERT INTO contrato_aditivo_ajustes (aditivo_id, item_id) VALUES ($1, $2)`, [
          ad,
          item.rows[0]!.id,
        ]),
        VIOLA_CHECK,
      );
    });
  });

  it("anexo de aditivo é aceito pelo banco (entidade 'aditivo')", async () => {
    const pasta = await dono().query<{ id: string }>(
      `INSERT INTO pastas_sharepoint (caminho, graph_item_id) VALUES ($1, 'g') RETURNING id`,
      [`teste/${unico("p")}`],
    );
    await como(["financeiro"], (c) =>
      c.query(
        `INSERT INTO anexos (entidade, entidade_id, tipo_documento, pasta_id, graph_item_id,
                             nome_original, nome_armazenado, tamanho, sha256, mime)
         VALUES ('aditivo', $1, 'ADITIVO', $2, $3, 'a.pdf', 'a.pdf', 10, $4, 'application/pdf')`,
        [randomUUID(), pasta.rows[0]!.id, `g-${randomUUID()}`, "c".repeat(64)],
      ),
    );
    expect(true).toBe(true);
  });
});
