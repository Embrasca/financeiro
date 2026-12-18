import { describe, expect, it } from "vitest";
import { como, dono, falhaCom, unico } from "./ajuda";

const SEM_PERMISSAO = "42501";
const VIOLA_CHECK = "23514";

describe("planejamento (0024)", () => {
  it("valor atual = último saldo informado + aportes − resgates posteriores", async () => {
    const id = await como(["financeiro"], async (c) => {
      const a = await c.query<{ id: string }>(
        `INSERT INTO aplicacoes (nome, tipo) VALUES ($1, 'renda_fixa') RETURNING id`,
        [`CDB ${unico("a")}`],
      );
      const i = a.rows[0]!.id;
      const mov = (d: string, t: string, v: string) =>
        c.query(
          `INSERT INTO aplicacao_movimentos (aplicacao_id, data, tipo, valor) VALUES ($1,$2,$3,$4)`,
          [i, d, t, v],
        );
      await mov("2026-01-10", "aporte", "10000");
      await mov("2026-06-30", "saldo", "10500");
      await mov("2026-07-10", "aporte", "2000");
      await mov("2026-08-01", "resgate", "500");
      return i;
    });
    const r = (
      await dono().query(
        "SELECT investido::float, valor_atual::float FROM aplicacoes_resumo WHERE id = $1",
        [id],
      )
    ).rows[0];
    expect(r.investido).toBe(11500);
    expect(r.valor_atual).toBe(12000);
  });

  it("sem saldo informado, valor atual = investido; movimento não se altera", async () => {
    const id = await como(["aprovador"], async (c) => {
      const a = await c.query<{ id: string }>(
        `INSERT INTO aplicacoes (nome, tipo) VALUES ($1, 'fundo') RETURNING id`,
        [`F ${unico("f")}`],
      );
      await c.query(
        `INSERT INTO aplicacao_movimentos (aplicacao_id, data, tipo, valor) VALUES ($1,'2026-02-01','aporte',3000)`,
        [a.rows[0]!.id],
      );
      return a.rows[0]!.id;
    });
    expect(
      (await dono().query("SELECT valor_atual::float FROM aplicacoes_resumo WHERE id = $1", [id]))
        .rows[0].valor_atual,
    ).toBe(3000);
    await falhaCom(
      como(["financeiro"], (c) =>
        c.query("UPDATE aplicacao_movimentos SET valor = 1 WHERE aplicacao_id = $1", [id]),
      ),
      "42501",
    );
  });

  it("resgate maior que a aplicação é recusado", async () => {
    await falhaCom(
      como(["financeiro"], async (c) => {
        const a = await c.query<{ id: string }>(
          `INSERT INTO aplicacoes (nome, tipo) VALUES ($1, 'outro') RETURNING id`,
          [`O ${unico("o")}`],
        );
        await c.query(
          `INSERT INTO aplicacao_movimentos (aplicacao_id, data, tipo, valor) VALUES ($1,'2026-02-01','aporte',100)`,
          [a.rows[0]!.id],
        );
        await c.query(
          `INSERT INTO aplicacao_movimentos (aplicacao_id, data, tipo, valor) VALUES ($1,'2026-03-01','resgate',500)`,
          [a.rows[0]!.id],
        );
      }),
      VIOLA_CHECK,
    );
  });

  it("contador não enxerga nem cria planos", async () => {
    await como(["financeiro"], (c) =>
      c.query(
        `INSERT INTO planos (nome, tipo, valor_alvo, data_alvo) VALUES ($1,'compra',1000,'2027-03-01')`,
        [`P ${unico("p")}`],
      ),
    );
    const n = await como(["contador"], (c) => c.query("SELECT count(*)::int AS n FROM planos"));
    expect(n.rows[0].n).toBe(0);
    await falhaCom(
      como(["contador"], (c) =>
        c.query(
          `INSERT INTO planos (nome, tipo, valor_alvo, data_alvo) VALUES ('Teste','compra',1000,'2027-03-01')`,
        ),
      ),
      SEM_PERMISSAO,
    );
  });

  it("plano com fonte de aplicação; fonte de outra origem não aceita aplicação", async () => {
    await falhaCom(
      como(["financeiro"], async (c) => {
        const p = await c.query<{ id: string }>(
          `INSERT INTO planos (nome, tipo, valor_alvo, data_alvo) VALUES ($1,'compra',1000,'2027-03-01') RETURNING id`,
          [`P ${unico("p")}`],
        );
        const a = await c.query<{ id: string }>(
          `INSERT INTO aplicacoes (nome, tipo) VALUES ($1, 'outro') RETURNING id`,
          [`O ${unico("o")}`],
        );
        await c.query(
          `INSERT INTO plano_fontes (plano_id, origem, descricao, valor, aplicacao_id) VALUES ($1,'caixa','Caixa',500,$2)`,
          [p.rows[0]!.id, a.rows[0]!.id],
        );
      }),
      VIOLA_CHECK,
    );
  });
});
