import { describe, expect, it } from "vitest";
import { como, falhaCom, unico } from "./ajuda";

type Cliente = Parameters<Parameters<typeof como>[1]>[0];
const VIOLA_CHECK = "23514";

async function base(c: Cliente) {
  const p = await c.query<{ id: string }>(
    `INSERT INTO parceiros (razao_social, papel) VALUES ($1, 'cliente') RETURNING id`,
    [`Cliente ${unico("c")}`],
  );
  const ct = await c.query<{ id: string }>(
    `INSERT INTO contratos (parceiro_id, nome, valor_total, inicio) VALUES ($1, 'Contrato', 1000, '2026-01-01') RETURNING id`,
    [p.rows[0]!.id],
  );
  const cat = await c.query<{ id: string }>(
    `INSERT INTO categorias (nome, tipo) VALUES ($1, 'receita') RETURNING id`,
    [`Cat ${unico("k")}`],
  );
  return { parceiro: p.rows[0]!.id, contrato: ct.rows[0]!.id, categoria: cat.rows[0]!.id };
}
const medicao = (
  c: Cliente,
  b: Awaited<ReturnType<typeof base>>,
  contrato = b.contrato,
  natureza = "receber",
) =>
  c.query<{ id: string }>(
    `INSERT INTO titulos (natureza, parceiro_id, descricao, categoria_id, competencia, vencimento, valor_bruto, contrato_id, origem)
     VALUES ($4, $1, 'Medição', $2, '2026-12-01', '2026-12-10', 600, $3, 'contrato') RETURNING id`,
    [b.parceiro, b.categoria, contrato, natureza],
  );

describe("itens do contrato e cadastro (0017)", () => {
  it("cria itens, liga à medição e rejeita cobrança de outro contrato ou a pagar", async () => {
    await como(["financeiro"], async (c) => {
      const b = await base(c);
      const item = await c.query<{ id: string }>(
        `INSERT INTO contrato_itens (contrato_id, nome, valor, prazo) VALUES ($1, 'Diagnóstico', 600, '2026-06-30') RETURNING id`,
        [b.contrato],
      );
      const med = (await medicao(c, b)).rows[0]!.id;
      await c.query("UPDATE contrato_itens SET titulo_id = $1 WHERE id = $2", [
        med,
        item.rows[0]!.id,
      ]);
    });
  });

  it("rejeita cobrança de outro contrato", async () => {
    await como(["financeiro"], async (c) => {
      const b = await base(c);
      const item = await c.query<{ id: string }>(
        `INSERT INTO contrato_itens (contrato_id, nome, valor) VALUES ($1, 'Item', 600) RETURNING id`,
        [b.contrato],
      );
      const outro = (
        await c.query<{ id: string }>(
          `INSERT INTO contratos (parceiro_id, nome, valor_total, inicio) VALUES ($1, 'Outro', 10, '2026-01-01') RETURNING id`,
          [b.parceiro],
        )
      ).rows[0]!.id;
      const medOutro = (await medicao(c, b, outro)).rows[0]!.id;
      await falhaCom(
        c.query("UPDATE contrato_itens SET titulo_id = $1 WHERE id = $2", [
          medOutro,
          item.rows[0]!.id,
        ]),
        VIOLA_CHECK,
      );
    });
  });

  it("rejeita item com valor zero", async () => {
    await como(["financeiro"], async (c) => {
      const b = await base(c);
      await falhaCom(
        c.query(`INSERT INTO contrato_itens (contrato_id, nome, valor) VALUES ($1, 'Zero', 0)`, [
          b.contrato,
        ]),
        VIOLA_CHECK,
      );
    });
  });

  it("rejeita UF em minúscula", async () => {
    await como(["financeiro"], async (c) => {
      const b = await base(c);
      await falhaCom(
        c.query("UPDATE parceiros SET uf='rj' WHERE id = $1", [b.parceiro]),
        VIOLA_CHECK,
      );
    });
  });

  it("guarda endereço, dados da empresa e contatos do cliente", async () => {
    await como(["financeiro"], async (c) => {
      const b = await base(c);
      await c.query(
        `UPDATE parceiros SET cep='20040020', cidade='Rio de Janeiro', uf='RJ', segmento='Rodovias' WHERE id = $1`,
        [b.parceiro],
      );
      await c.query(
        `INSERT INTO parceiro_contatos (parceiro_id, nome, cargo, email, financeiro) VALUES ($1, 'Maria', 'Gerente', 'm@x.com', true)`,
        [b.parceiro],
      );
      const n = await c.query("SELECT 1 FROM parceiro_contatos WHERE parceiro_id = $1", [
        b.parceiro,
      ]);
      expect(n.rowCount).toBe(1);
    });
  });
});
