import { randomUUID } from "node:crypto";
import type pg from "pg";
import { describe, expect, it } from "vitest";
import { como, comSessao, criarConta, criarSessao, dono, falhaCom, type Perfil } from "./ajuda";

type Partida = { conta: string; natureza: "D" | "C"; valor: string };

/** Insere cabeçalho + partidas no cliente (mesma transação). Devolve o id. */
async function lancar(
  c: pg.PoolClient,
  partidas: Partida[],
  opts: { tipo?: "automatico" | "ajuste"; data?: string } = {},
) {
  const tipo = opts.tipo ?? "automatico";
  const { rows } = await c.query<{ id: string }>(
    `INSERT INTO lancamentos (data, historico, tipo, origem, origem_id)
     VALUES ($1, 'Lançamento de teste', $2, $3, $4) RETURNING id`,
    [
      opts.data ?? "2026-12-08",
      tipo,
      tipo === "ajuste" ? "ajuste" : "titulo",
      tipo === "ajuste" ? null : randomUUID(),
    ],
  );
  const id = rows[0]!.id;
  let ordem = 1;
  for (const p of partidas) {
    await c.query(
      `INSERT INTO partidas (lancamento_id, ordem, conta_contabil_id, natureza, valor)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, ordem++, p.conta, p.natureza, p.valor],
    );
  }
  return id;
}

async function contas() {
  return { a: await criarConta({ natureza: "D" }), b: await criarConta({ natureza: "C" }) };
}

const balanceado = (a: string, b: string, valor = "150.25"): Partida[] => [
  { conta: a, natureza: "D", valor },
  { conta: b, natureza: "C", valor },
];

describe("Lançamentos: débito = crédito (0007)", () => {
  it("lançamento balanceado é aceito, numerado e visível a todos os perfis de leitura", async () => {
    const { a, b } = await contas();
    const id = await como(["financeiro"], (c) => lancar(c, balanceado(a, b)));
    for (const p of ["aprovador", "contador", "ti"] as Perfil[]) {
      const n = await como(
        [p],
        async (c) =>
          (await c.query("SELECT 1 FROM partidas WHERE lancamento_id = $1", [id])).rowCount,
      );
      expect(n).toBe(2);
    }
    const { rows } = await dono().query(
      "SELECT numero, competencia::text FROM lancamentos WHERE id = $1",
      [id],
    );
    expect(Number(rows[0]!.numero)).toBeGreaterThan(0);
    expect(rows[0]!.competencia).toBe("2026-12-01");
  });

  it("várias partidas por lado são aceitas quando as somas batem", async () => {
    const { a, b } = await contas();
    const c2 = await criarConta();
    await expect(
      como(["financeiro"], (c) =>
        lancar(c, [
          { conta: a, natureza: "D", valor: "100.10" },
          { conta: c2, natureza: "D", valor: "0.90" },
          { conta: b, natureza: "C", valor: "101.00" },
        ]),
      ),
    ).resolves.toBeTruthy();
  });

  it("desbalanceado é recusado no COMMIT (nem um centavo de diferença)", async () => {
    const { a, b } = await contas();
    await falhaCom(
      como(["financeiro"], (c) =>
        lancar(c, [
          { conta: a, natureza: "D", valor: "100.00" },
          { conta: b, natureza: "C", valor: "99.99" },
        ]),
      ),
      "EMB03",
    );
  });

  it("lançamento sem partidas, ou só com débitos, é recusado", async () => {
    const { a } = await contas();
    await falhaCom(
      como(["financeiro"], (c) => lancar(c, [])),
      "EMB03",
    );
    await falhaCom(
      como(["financeiro"], (c) => lancar(c, [{ conta: a, natureza: "D", valor: "10.00" }])),
      "EMB03",
    );
  });

  it("partidas não entram depois do COMMIT do lançamento", async () => {
    const { a, b } = await contas();
    const id = await como(["financeiro"], (c) => lancar(c, balanceado(a, b)));
    await falhaCom(
      como(["financeiro"], (c) =>
        c.query(
          `INSERT INTO partidas (lancamento_id, ordem, conta_contabil_id, natureza, valor)
           VALUES ($1, 9, $2, 'D', '1.00'), ($1, 10, $3, 'C', '1.00')`,
          [id, a, b],
        ),
      ),
      "EMB01",
    );
  });

  it("conta sintética ou inativa é recusada", async () => {
    const { b } = await contas();
    const sintetica = await criarConta({ tipo: "sintetica" });
    const inativa = await criarConta({ ativa: false });
    for (const conta of [sintetica, inativa]) {
      await falhaCom(
        como(["financeiro"], (c) => lancar(c, balanceado(conta, b))),
        "EMB04",
      );
    }
  });

  it("não altera nem exclui: nem o runtime, nem o dono do banco", async () => {
    const { a, b } = await contas();
    const id = await como(["financeiro"], (c) => lancar(c, balanceado(a, b)));
    await falhaCom(
      como(["contador"], (c) =>
        c.query("UPDATE lancamentos SET historico = 'alterado' WHERE id = $1", [id]),
      ),
      "42501",
    );
    await falhaCom(
      como(["financeiro"], (c) => c.query("DELETE FROM partidas WHERE lancamento_id = $1", [id])),
      "42501",
    );
    await falhaCom(
      dono().query("UPDATE lancamentos SET historico = 'alterado' WHERE id = $1", [id]),
      "EMB01",
    );
    await falhaCom(
      dono().query("UPDATE partidas SET valor = 999 WHERE lancamento_id = $1", [id]),
      "EMB01",
    );
    await falhaCom(dono().query("DELETE FROM lancamentos WHERE id = $1", [id]), "EMB01");
  });

  it("perfis: só financeiro lança automático; só contador lança ajuste; aprovador e ti não lançam", async () => {
    const { a, b } = await contas();
    // O trigger roda antes do WITH CHECK do RLS: a recusa chega como EMB12.
    for (const p of ["aprovador", "ti"] as Perfil[]) {
      await falhaCom(
        como([p], (c) => lancar(c, balanceado(a, b))),
        "EMB12",
      );
    }
    await falhaCom(
      como(["contador"], (c) => lancar(c, balanceado(a, b))),
      "EMB12",
    );
    await falhaCom(
      como(["financeiro"], (c) => lancar(c, balanceado(a, b), { tipo: "ajuste" })),
      "EMB12",
    );
    await expect(
      como(["contador"], (c) => lancar(c, balanceado(a, b), { tipo: "ajuste" })),
    ).resolves.toBeTruthy();
  });

  it("competência fechada recusa lançamento", async () => {
    const { a, b } = await contas();
    const comp = "2025-03-01";
    const fin = await criarSessao(["financeiro"], "fin-fecha-0007");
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
      como(["financeiro"], (c) => lancar(c, balanceado(a, b), { data: "2025-03-20" })),
      "EMB02",
    );
  });

  it("inclusão fica na auditoria com o usuário da sessão", async () => {
    const { a, b } = await contas();
    const s = await criarSessao(["financeiro"], "fin-audita-0007");
    const id = await comSessao(s.hash, (c) => lancar(c, balanceado(a, b)));
    const { rows } = await dono().query(
      "SELECT usuario_id FROM auditoria WHERE entidade = 'lancamentos' AND entidade_id = $1",
      [id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.usuario_id).toBe(s.usuarioId);
  });

  it("lote de exportação: o contador marca uma vez; não troca depois", async () => {
    const { a, b } = await contas();
    const id = await como(["financeiro"], (c) => lancar(c, balanceado(a, b)));
    const lote = randomUUID();
    await como(["contador"], (c) =>
      c.query("UPDATE lancamentos SET lote_exportacao_id = $2 WHERE id = $1", [id, lote]),
    );
    await falhaCom(
      como(["contador"], (c) =>
        c.query("UPDATE lancamentos SET lote_exportacao_id = $2 WHERE id = $1", [id, randomUUID()]),
      ),
      "EMB01",
    );
  });
});

describe("Estorno (0007)", () => {
  it("inverte as partidas, mantém o original e só acontece uma vez", async () => {
    const { a, b } = await contas();
    const id = await como(["financeiro"], (c) => lancar(c, balanceado(a, b, "80.00")));
    const estorno = await como(["financeiro"], async (c) => {
      const { rows } = await c.query<{ id: string }>(
        "SELECT lancamento_estornar($1, 'Título cancelado por duplicidade') AS id",
        [id],
      );
      return rows[0]!.id;
    });
    const { rows } = await dono().query<{ conta_contabil_id: string; natureza: string }>(
      "SELECT conta_contabil_id, natureza FROM partidas WHERE lancamento_id = $1 ORDER BY ordem",
      [estorno],
    );
    expect(rows.map((r) => [r.conta_contabil_id, r.natureza])).toEqual([
      [a, "C"],
      [b, "D"],
    ]);
    await falhaCom(
      como(["financeiro"], (c) =>
        c.query("SELECT lancamento_estornar($1, 'Segunda tentativa de estorno')", [id]),
      ),
      "23505",
    );
    await falhaCom(
      como(["financeiro"], (c) =>
        c.query("SELECT lancamento_estornar($1, 'Estorno de um estorno')", [estorno]),
      ),
      "EMB14",
    );
  });

  it("exige motivo e o perfil do lançamento original", async () => {
    const { a, b } = await contas();
    const auto = await como(["financeiro"], (c) => lancar(c, balanceado(a, b)));
    const ajuste = await como(["contador"], (c) => lancar(c, balanceado(a, b), { tipo: "ajuste" }));
    await falhaCom(
      como(["financeiro"], (c) => c.query("SELECT lancamento_estornar($1, 'curto')", [auto])),
      "23514",
    );
    await falhaCom(
      como(["contador"], (c) =>
        c.query("SELECT lancamento_estornar($1, 'Contador tentando estornar automático')", [auto]),
      ),
      "EMB12",
    );
    await falhaCom(
      como(["financeiro"], (c) =>
        c.query("SELECT lancamento_estornar($1, 'Financeiro tentando estornar ajuste')", [ajuste]),
      ),
      "EMB12",
    );
    await expect(
      como(["contador"], (c) =>
        c.query("SELECT lancamento_estornar($1, 'Ajuste lançado em duplicidade')", [ajuste]),
      ),
    ).resolves.toBeTruthy();
  });

  it("estorno montado à mão precisa espelhar o original", async () => {
    const { a, b } = await contas();
    const outra = await criarConta();
    const id = await como(["financeiro"], (c) => lancar(c, balanceado(a, b, "50.00")));
    await falhaCom(
      como(["financeiro"], async (c) => {
        const { rows } = await c.query<{ id: string }>(
          `INSERT INTO lancamentos (data, historico, tipo, origem, estorno_de_id, motivo_estorno)
           VALUES ('2026-12-08', 'Estorno torto', 'estorno', 'estorno', $1, 'Motivo do estorno torto')
           RETURNING id`,
          [id],
        );
        await c.query(
          `INSERT INTO partidas (lancamento_id, ordem, conta_contabil_id, natureza, valor)
           VALUES ($1, 1, $2, 'D', '50.00'), ($1, 2, $3, 'C', '50.00')`,
          [rows[0]!.id, outra, a],
        );
      }),
      "EMB14",
    );
  });
});

describe("Alerta de perfis alterados (0008)", () => {
  it("administrador que se dá um perfil financeiro gera alerta crítico ao aprovador e à TI", async () => {
    const { hash, usuarioId } = await criarSessao([], `adm-alerta-${Date.now()}`, {
      administrador: true,
    });
    const { rows: eu } = await dono().query<{ email: string }>(
      "SELECT email FROM usuarios WHERE id = $1",
      [usuarioId],
    );
    await comSessao(hash, (c) =>
      c.query("SELECT usuario_alterar($1, $2, 'Admin', '{aprovador}'::perfil[], true, true)", [
        usuarioId,
        eu[0]!.email,
      ]),
    );
    const { rows } = await dono().query<{ titulo: string; perfis_destino: string }>(
      `SELECT titulo, perfis_destino::text FROM alertas
       WHERE tipo = 'perfis_alterados' AND entidade_id = $1 ORDER BY criado_em DESC LIMIT 1`,
      [usuarioId],
    );
    expect(rows[0]?.titulo).toBe("Administrador alterou os próprios perfis");
    expect(rows[0]?.perfis_destino).toBe("{aprovador,ti}");
  });

  it("último login (sem mudar perfis) não gera alerta", async () => {
    const s = await criarSessao(["financeiro"], `fin-sem-alerta-${Date.now()}`);
    await criarSessao(["financeiro"], `fin-sem-alerta-x-${Date.now()}`);
    const { rows } = await dono().query(
      "SELECT count(*)::int AS n FROM alertas WHERE tipo = 'perfis_alterados' AND entidade_id = $1",
      [s.usuarioId],
    );
    // Só o alerta do cadastro inicial (com perfil), nenhum pelo login.
    expect(rows[0]!.n).toBe(1);
  });
});
