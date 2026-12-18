import { describe, expect, it } from "vitest";
import { como, dono, falhaCom, unico } from "./ajuda";

const SEM_PERMISSAO = "42501";
type Cliente = Parameters<Parameters<typeof como>[1]>[0];

async function modelo(
  c: Cliente,
  extra: {
    dia?: number;
    inicio?: string;
    fim?: string | null;
    valor?: string;
    aDefinir?: boolean;
  } = {},
) {
  const p = await c.query<{ id: string }>(
    `INSERT INTO parceiros (razao_social, papel) VALUES ($1, 'ambos') RETURNING id`,
    [`Forn ${unico("p")}`],
  );
  const k = await c.query<{ id: string }>(
    `INSERT INTO categorias (nome, tipo) VALUES ($1, 'despesa') RETURNING id`,
    [`Cat ${unico("c")}`],
  );
  const r = await c.query<{ id: string }>(
    `INSERT INTO modelos_recorrentes (natureza, parceiro_id, descricao, categoria_id, dia_vencimento,
                                      valor_bruto, valor_a_definir, data_inicio, data_fim)
     VALUES ('pagar', $1, 'Aluguel', $2, $3, $4, $5, $6, $7) RETURNING id`,
    [
      p.rows[0]!.id,
      k.rows[0]!.id,
      extra.dia ?? 5,
      extra.aDefinir ? "0" : (extra.valor ?? "2500"),
      extra.aDefinir ?? false,
      extra.inicio ?? "2027-01-01",
      extra.fim ?? null,
    ],
  );
  return r.rows[0]!.id;
}

const contas = async (id: string) =>
  (
    await dono().query(
      "SELECT competencia::text, vencimento::text, valor_bruto::text, origem FROM titulos WHERE modelo_recorrente_id = $1 ORDER BY competencia",
      [id],
    )
  ).rows;

describe("modelos recorrentes (0023)", () => {
  it("gera uma conta por mês, no dia certo, e não duplica ao rodar de novo", async () => {
    const id = await como(["financeiro"], async (c) => {
      const m = await modelo(c, { dia: 31 });
      const r1 = await c.query<{ n: number }>("SELECT recorrencia_gerar('2027-03-10') AS n");
      expect(r1.rows[0]!.n).toBeGreaterThanOrEqual(3);
      const r2 = await c.query<{ n: number }>("SELECT recorrencia_gerar('2027-03-10') AS n");
      expect(r2.rows[0]!.n).toBe(0);
      return m;
    });
    const l = await contas(id);
    expect(l.map((x) => x.vencimento)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
    expect(l[0]!.origem).toBe("recorrencia");
  });

  it("respeita o fim, e modelo pausado não gera", async () => {
    const id = await como(["financeiro"], async (c) => {
      const m = await modelo(c, { fim: "2027-02-01" });
      await c.query("SELECT recorrencia_gerar('2027-06-01')");
      return m;
    });
    expect((await contas(id)).length).toBe(2);
    const pausado = await como(["financeiro"], async (c) => {
      const m = await modelo(c);
      await c.query("UPDATE modelos_recorrentes SET ativo = false WHERE id = $1", [m]);
      await c.query("SELECT recorrencia_gerar('2027-06-01')");
      return m;
    });
    expect((await contas(pausado)).length).toBe(0);
  });

  it("valor a definir vira conta 'a definir'", async () => {
    const id = await como(["financeiro"], async (c) => {
      const m = await modelo(c, { aDefinir: true });
      await c.query("SELECT recorrencia_gerar('2027-01-15')");
      return m;
    });
    const l = await dono().query(
      "SELECT valor_a_definir FROM titulos WHERE modelo_recorrente_id = $1",
      [id],
    );
    expect(l.rows[0].valor_a_definir).toBe(true);
  });

  it("conta cancelada não é recriada", async () => {
    const id = await como(["financeiro"], async (c) => {
      const m = await modelo(c);
      await c.query("SELECT recorrencia_gerar('2027-01-15')");
      await c.query(
        "UPDATE titulos SET situacao = 'cancelada', motivo_cancelamento = 'Não vai mais ocorrer' WHERE modelo_recorrente_id = $1",
        [m],
      );
      const r = await c.query<{ n: number }>("SELECT recorrencia_gerar('2027-01-15') AS n");
      expect(r.rows[0]!.n).toBe(0);
      return m;
    });
    expect((await contas(id)).length).toBe(1);
  });

  it("só o financeiro cria modelo", async () => {
    const cod = await como(["financeiro"], async (c) => {
      const p = await c.query<{ id: string }>(
        `INSERT INTO parceiros (razao_social, papel) VALUES ($1, 'ambos') RETURNING id`,
        [`Forn ${unico("p")}`],
      );
      const k = await c.query<{ id: string }>(
        `INSERT INTO categorias (nome, tipo) VALUES ($1, 'despesa') RETURNING id`,
        [`Cat ${unico("c")}`],
      );
      return { p: p.rows[0]!.id, k: k.rows[0]!.id };
    });
    await falhaCom(
      como(["contador"], (c) =>
        c.query(
          `INSERT INTO modelos_recorrentes (natureza, parceiro_id, descricao, categoria_id, dia_vencimento, valor_bruto, data_inicio)
           VALUES ('pagar', $1, 'Aluguel', $2, 5, 100, '2027-01-01')`,
          [cod.p, cod.k],
        ),
      ),
      SEM_PERMISSAO,
    );
  });
});
