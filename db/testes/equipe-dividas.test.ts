import { describe, expect, it } from "vitest";
import { como, dono, falhaCom, unico } from "./ajuda";

const VIOLA_CHECK = "23514";

async function base(c: Parameters<Parameters<typeof como>[1]>[0]) {
  const p = await c.query<{ id: string }>(
    `INSERT INTO parceiros (razao_social, papel) VALUES ($1, 'ambos') RETURNING id`,
    [`P ${unico("p")}`],
  );
  const k = await c.query<{ id: string }>(
    `INSERT INTO categorias (nome, tipo) VALUES ($1, 'despesa') RETURNING id`,
    [`Cat ${unico("c")}`],
  );
  return { p: p.rows[0]!.id, k: k.rows[0]!.id };
}

describe("equipe (0025)", () => {
  it("a conta gerada leva o contrato do membro", async () => {
    const r = await como(["financeiro"], async (c) => {
      const b = await base(c);
      const cli = await c.query<{ id: string }>(
        `INSERT INTO parceiros (razao_social, papel) VALUES ($1, 'cliente') RETURNING id`,
        [`Cli ${unico("x")}`],
      );
      const ct = await c.query<{ id: string }>(
        `INSERT INTO contratos (parceiro_id, nome, valor_total, inicio) VALUES ($1, $2, 100000, '2027-01-01') RETURNING id`,
        [cli.rows[0]!.id, `Contrato ${unico("ct")}`],
      );
      const m = await c.query<{ id: string }>(
        `INSERT INTO modelos_recorrentes (natureza, parceiro_id, descricao, categoria_id, dia_vencimento,
                valor_bruto, data_inicio, vinculo, funcao, contrato_id)
         VALUES ('pagar', $1, 'Prestação de serviços', $2, 10, 5000, '2027-01-01', 'pj', 'Analista', $3) RETURNING id`,
        [b.p, b.k, ct.rows[0]!.id],
      );
      await c.query("SELECT recorrencia_gerar('2027-01-15')");
      return { m: m.rows[0]!.id, ct: ct.rows[0]!.id };
    });
    const t = (
      await dono().query("SELECT contrato_id FROM titulos WHERE modelo_recorrente_id = $1", [r.m])
    ).rows;
    expect(t.length).toBe(1);
    expect(t[0].contrato_id).toBe(r.ct);
  });

  it("vínculo inválido é recusado", async () => {
    await falhaCom(
      como(["financeiro"], async (c) => {
        const b = await base(c);
        await c.query(
          `INSERT INTO modelos_recorrentes (natureza, parceiro_id, descricao, categoria_id, dia_vencimento, valor_bruto, data_inicio, vinculo)
           VALUES ('pagar', $1, 'X Y', $2, 10, 100, '2027-01-01', 'estagiario')`,
          [b.p, b.k],
        );
      }),
      VIOLA_CHECK,
    );
  });
});

describe("dívidas (0026)", () => {
  async function divida(
    c: Parameters<Parameters<typeof como>[1]>[0],
    total: string | null = "50000",
  ) {
    const b = await base(c);
    const d = await c.query<{ id: string }>(
      `INSERT INTO dividas (nome, tipo, parceiro_id, categoria_id, valor_total) VALUES ($1,'imposto',$2,$3,$4) RETURNING id`,
      [`Dívida ${unico("d")}`, b.p, b.k, total],
    );
    return d.rows[0]!.id;
  }

  it("gera parcelas mensais, no mesmo dia, e calcula o saldo devedor", async () => {
    const id = await como(["financeiro"], async (c) => {
      const d = await divida(c);
      const n = await c.query<{ n: number }>(
        "SELECT divida_gerar_parcelas($1, 4, 15000, '2027-01-31') AS n",
        [d],
      );
      expect(n.rows[0]!.n).toBe(4);
      return d;
    });
    const t = (
      await dono().query(
        "SELECT vencimento::text, divida_parcela, origem FROM titulos WHERE divida_id = $1 ORDER BY divida_parcela",
        [id],
      )
    ).rows;
    expect(t.map((x) => x.vencimento)).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
    ]);
    expect(t[0].origem).toBe("divida");
    const r = (
      await dono().query(
        "SELECT parcelas_qtd, parcelado_total::float, saldo_devedor::float FROM dividas_resumo WHERE id = $1",
        [id],
      )
    ).rows[0];
    expect(r.parcelas_qtd).toBe(4);
    expect(r.parcelado_total).toBe(60000);
    expect(r.saldo_devedor).toBe(60000);
  });

  it("sem plano o saldo é o valor total; com plano ativo não gera de novo", async () => {
    const id = await como(["financeiro"], async (c) => divida(c, "20000"));
    expect(
      (
        await dono().query("SELECT saldo_devedor::float AS s FROM dividas_resumo WHERE id = $1", [
          id,
        ])
      ).rows[0].s,
    ).toBe(20000);
    await falhaCom(
      como(["financeiro"], async (c) => {
        await c.query("SELECT divida_gerar_parcelas($1, 2, 1000, '2027-01-10')", [id]);
        await c.query("SELECT divida_gerar_parcelas($1, 2, 1000, '2027-01-10')", [id]);
      }),
      VIOLA_CHECK,
    );
  });

  it("dívida sem valor (a definir) é aceita", async () => {
    const id = await como(["financeiro"], async (c) => divida(c, null));
    expect(
      (
        await dono().query("SELECT saldo_devedor::float AS s FROM dividas_resumo WHERE id = $1", [
          id,
        ])
      ).rows[0].s,
    ).toBe(0);
  });
});
