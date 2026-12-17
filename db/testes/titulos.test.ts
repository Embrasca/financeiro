import { describe, expect, it } from "vitest";
import { como, comSessao, criarSessao, dono, falhaCom, unico, type Perfil } from "./ajuda";

const VIOLA_CHECK = "23514";
type Cliente = Parameters<Parameters<typeof como>[1]>[0];

async function base() {
  return como(["financeiro"], async (c) => {
    const p = await c.query<{ id: string }>(
      `INSERT INTO parceiros (razao_social, papel) VALUES ($1, 'fornecedor') RETURNING id`,
      [`Fornecedor ${unico("f")}`],
    );
    const k = await c.query<{ id: string }>(
      `INSERT INTO categorias (nome, tipo) VALUES ($1, 'despesa') RETURNING id`,
      [`Categoria ${unico("c")}`],
    );
    return { parceiro: p.rows[0]!.id, categoria: k.rows[0]!.id };
  });
}

type Opc = { valor?: string; aDefinir?: boolean; competencia?: string; vencimento?: string };
const inserir = (c: Cliente, b: { parceiro: string; categoria: string }, o: Opc = {}) =>
  c.query<{ id: string }>(
    `INSERT INTO titulos (natureza, parceiro_id, descricao, categoria_id, competencia, vencimento,
                          valor_bruto, valor_a_definir)
     VALUES ('pagar', $1, 'Conta de teste', $2, $3, $4, $5, $6) RETURNING id`,
    [
      b.parceiro,
      b.categoria,
      o.competencia ?? "2026-12-01",
      o.vencimento ?? "2026-12-31",
      o.valor ?? "100.00",
      o.aDefinir ?? false,
    ],
  );
const comoFin = <T>(fn: (c: Cliente) => Promise<T>) => como(["financeiro"], fn);

describe("títulos (0011)", () => {
  it("financeiro cria uma conta prevista; categoria sem conta contábil é aceita", async () => {
    const b = await base();
    const id = await comoFin(async (c) => (await inserir(c, b)).rows[0]!.id);
    const { rows } = await dono().query(
      "SELECT situacao, valor_liquido FROM titulos WHERE id = $1",
      [id],
    );
    expect(rows[0]).toMatchObject({ situacao: "prevista", valor_liquido: "100.00" });
  });

  it("valor a definir exige valor zero, e valor zero exige a marca", async () => {
    const b = await base();
    await comoFin((c) => inserir(c, b, { valor: "0", aDefinir: true }));
    await falhaCom(
      comoFin((c) => inserir(c, b, { valor: "0" })),
      VIOLA_CHECK,
    );
    await falhaCom(
      comoFin((c) => inserir(c, b, { valor: "50", aDefinir: true })),
      VIOLA_CHECK,
    );
  });

  it("só o financeiro inclui; os outros perfis só leem", async () => {
    const b = await base();
    for (const perfil of ["aprovador", "contador", "ti"] as Perfil[]) {
      await falhaCom(
        como([perfil], (c) => inserir(c, b)),
        "42501",
      );
    }
    await comoFin((c) => inserir(c, b));
    await como(["aprovador"], async (c) => {
      expect((await c.query("SELECT id FROM titulos")).rowCount).toBeGreaterThan(0);
    });
  });

  it("não há exclusão", async () => {
    const b = await base();
    const id = await comoFin(async (c) => (await inserir(c, b)).rows[0]!.id);
    await falhaCom(
      comoFin((c) => c.query("DELETE FROM titulos WHERE id = $1", [id])),
      "42501",
    );
  });

  it("cancelar exige motivo, e cancelada não muda mais", async () => {
    const b = await base();
    const id = await comoFin(async (c) => (await inserir(c, b)).rows[0]!.id);
    await falhaCom(
      comoFin((c) => c.query("UPDATE titulos SET situacao = 'cancelada' WHERE id = $1", [id])),
      VIOLA_CHECK,
    );
    await comoFin((c) =>
      c.query(
        "UPDATE titulos SET situacao = 'cancelada', motivo_cancelamento = 'Lançada em duplicidade' WHERE id = $1",
        [id],
      ),
    );
    await falhaCom(
      comoFin((c) => c.query("UPDATE titulos SET descricao = 'Outra' WHERE id = $1", [id])),
      "EMB15",
    );
  });

  it("não dá para marcar como paga sem a baixa", async () => {
    const b = await base();
    const id = await comoFin(async (c) => (await inserir(c, b)).rows[0]!.id);
    await falhaCom(
      comoFin((c) => c.query("UPDATE titulos SET situacao = 'paga' WHERE id = $1", [id])),
      "EMB15",
    );
  });

  it("conta prevista pode ser editada (valor a definir → valor)", async () => {
    const b = await base();
    const id = await comoFin(
      async (c) => (await inserir(c, b, { valor: "0", aDefinir: true })).rows[0]!.id,
    );
    await comoFin((c) =>
      c.query("UPDATE titulos SET valor_bruto = 250.5, valor_a_definir = false WHERE id = $1", [
        id,
      ]),
    );
    const { rows } = await dono().query("SELECT valor_bruto FROM titulos WHERE id = $1", [id]);
    expect(rows[0]!.valor_bruto).toBe("250.50");
  });

  it("competência fechada recusa inclusão", async () => {
    const b = await base();
    const comp = "2024-02-01";
    const fin = await criarSessao(["financeiro"], "fin-fecha-0011");
    const periodo = await comSessao(fin.hash, async (c) => {
      const { rows } = await c.query<{ id: string }>(
        "INSERT INTO periodos (competencia) VALUES ($1) RETURNING id",
        [comp],
      );
      await c.query("UPDATE periodos SET situacao = 'em_fechamento' WHERE id = $1", [rows[0]!.id]);
      return rows[0]!.id;
    });
    await como(["aprovador"], (c) =>
      c.query("UPDATE periodos SET situacao = 'fechado' WHERE id = $1", [periodo]),
    );
    await falhaCom(
      comoFin((c) => inserir(c, b, { competencia: comp, vencimento: "2024-02-20" })),
      "EMB02",
    );
  });

  it("a inclusão fica na auditoria", async () => {
    const b = await base();
    const id = await comoFin(async (c) => (await inserir(c, b)).rows[0]!.id);
    const { rows } = await dono().query(
      "SELECT 1 FROM auditoria WHERE entidade = 'titulos' AND entidade_id = $1",
      [id],
    );
    expect(rows.length).toBeGreaterThan(0);
  });
});

describe("histórico da conta (0013)", () => {
  it("financeiro lê o histórico de uma conta sem acesso à auditoria geral", async () => {
    const eu = await criarSessao(["financeiro"], "hist-fin");
    const id = await comSessao(eu.hash, async (c) => {
      const p = await c.query<{ id: string }>(
        "INSERT INTO parceiros (razao_social, papel) VALUES ($1, 'fornecedor') RETURNING id",
        [`Forn hist ${Date.now()}`],
      );
      const cat = await c.query<{ id: string }>(
        "INSERT INTO categorias (nome, tipo) VALUES ($1, 'despesa') RETURNING id",
        [`Cat hist ${Date.now()}`],
      );
      const t = await c.query<{ id: string }>(
        `INSERT INTO titulos (natureza, parceiro_id, descricao, categoria_id, competencia, vencimento, valor_bruto)
         VALUES ('pagar', $1, 'Conta histórico', $2, '2026-12-01', '2026-12-20', 100) RETURNING id`,
        [p.rows[0]!.id, cat.rows[0]!.id],
      );
      await c.query("UPDATE titulos SET valor_bruto = 150 WHERE id = $1", [t.rows[0]!.id]);
      return t.rows[0]!.id;
    });
    const { rows } = await comSessao(eu.hash, (c) =>
      c.query("SELECT * FROM titulo_historico($1)", [id]),
    );
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.acao).sort()).toEqual(["alteracao", "inclusao"]);
  });
});
