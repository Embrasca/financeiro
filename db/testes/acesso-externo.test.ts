import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { como, comSessao, dono, falhaCom, runtime, unico } from "./ajuda";

const SEM_PERMISSAO = "42501";
const REGRA = "EMB13";

/** Financeiro monta um contrato com 2 itens e convida uma pessoa de fora. */
async function cenario(
  flags: {
    valores?: boolean;
    andamento?: boolean;
    custos?: boolean;
    documentos?: boolean;
    validade?: string;
  } = {},
) {
  const email = `${unico("ext")}@fora.test`;
  const base = await como(["financeiro"], async (c) => {
    const p = await c.query<{ id: string }>(
      `INSERT INTO parceiros (razao_social, papel) VALUES ($1, 'cliente') RETURNING id`,
      [`Cliente ${unico("c")}`],
    );
    const ct = await c.query<{ id: string }>(
      `INSERT INTO contratos (parceiro_id, nome, valor_total, inicio)
       VALUES ($1, 'Contrato X', 100000, '2026-01-01') RETURNING id`,
      [p.rows[0]!.id],
    );
    const contrato = ct.rows[0]!.id;
    const item = await c.query<{ id: string }>(
      `INSERT INTO contrato_itens (contrato_id, nome, valor) VALUES ($1, 'Relatório', 5000) RETURNING id`,
      [contrato],
    );
    const outro = await c.query<{ id: string }>(
      `INSERT INTO contratos (parceiro_id, nome, valor_total, inicio)
       VALUES ($1, 'Contrato Y', 9000, '2026-01-01') RETURNING id`,
      [p.rows[0]!.id],
    );
    const acesso = await c.query<{ id: string }>(
      `SELECT public.acesso_externo_convidar($1, 'Fulano Executor', $2, $3::date, $4, $5, $7, $6) AS id`,
      [
        contrato,
        email,
        flags.validade ?? new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10),
        flags.valores ?? false,
        flags.andamento ?? true,
        flags.custos ?? true,
        flags.documentos ?? false,
      ],
    );
    return {
      contrato,
      outro: outro.rows[0]!.id,
      item: item.rows[0]!.id,
      acesso: acesso.rows[0]!.id,
    };
  });
  // login pelo mesmo caminho da aplicação
  const p = runtime();
  const { rows } = await p.query<{ usuario_id: string; situacao: string }>(
    "SELECT * FROM public.usuario_entrar($1, $2)",
    [`oid-${email}`, email],
  );
  const hash = randomBytes(32).toString("hex");
  if (rows[0]!.situacao === "ok")
    await p.query("SELECT public.sessao_criar($1, $2, '127.0.0.1', 'vitest')", [
      rows[0]!.usuario_id,
      hash,
    ]);
  return { ...base, email, hash, situacao: rows[0]!.situacao, usuarioId: rows[0]!.usuario_id };
}

describe("acesso externo (0020)", () => {
  it("convidado entra, vê só o contrato liberado e nenhuma tabela financeira", async () => {
    const x = await cenario();
    expect(x.situacao).toBe("ok");
    const lista = await comSessao(x.hash, (c) => c.query("SELECT id FROM contratos"));
    expect(lista.rows.map((r) => r.id)).toEqual([x.contrato]);
    const titulos = await comSessao(x.hash, (c) => c.query("SELECT 1 FROM titulos"));
    expect(titulos.rowCount).toBe(0);
    const bancos = await comSessao(x.hash, (c) => c.query("SELECT 1 FROM contas_bancarias"));
    expect(bancos.rowCount).toBe(0);
    const usuarios = await comSessao(x.hash, (c) => c.query("SELECT 1 FROM usuarios"));
    expect(usuarios.rowCount).toBe(0);
    const itens = await comSessao(x.hash, (c) => c.query("SELECT id FROM contrato_itens"));
    expect(itens.rows.map((r) => r.id)).toEqual([x.item]);
    const acessos = await comSessao(x.hash, (c) => c.query("SELECT id FROM contrato_acessos"));
    expect(acessos.rows.map((r) => r.id)).toEqual([x.acesso]);
  });

  it("atualiza o andamento do item, mas não muda valor", async () => {
    const x = await cenario();
    await comSessao(x.hash, (c) =>
      c.query(
        `UPDATE contrato_itens SET entrega_situacao = 'entregue', entrega_obs = 'ok' WHERE id = $1`,
        [x.item],
      ),
    );
    const { rows } = await dono().query(
      "SELECT entrega_situacao, entrega_data FROM contrato_itens WHERE id = $1",
      [x.item],
    );
    expect(rows[0].entrega_situacao).toBe("entregue");
    expect(rows[0].entrega_data).not.toBeNull();
    await falhaCom(
      comSessao(x.hash, (c) =>
        c.query("UPDATE contrato_itens SET valor = 1 WHERE id = $1", [x.item]),
      ),
      SEM_PERMISSAO,
    );
  });

  it("sem a permissão de andamento, não atualiza", async () => {
    const x = await cenario({ andamento: false });
    const r = await comSessao(x.hash, (c) =>
      c.query("UPDATE contrato_itens SET entrega_situacao = 'entregue' WHERE id = $1", [x.item]),
    );
    expect(r.rowCount).toBe(0);
  });

  it("pedido de custo nasce pendente e só o financeiro decide", async () => {
    const x = await cenario();
    const ped = await comSessao(x.hash, (c) =>
      c.query<{ id: string; situacao: string }>(
        `INSERT INTO contrato_pedidos_custo (contrato_id, descricao, valor, data_despesa, situacao)
         VALUES ($1, 'Combustível', 300, '2026-02-01', 'aprovado') RETURNING id, situacao`,
        [x.contrato],
      ),
    );
    expect(ped.rows[0]!.situacao).toBe("pendente");
    const id = ped.rows[0]!.id;
    const r = await comSessao(x.hash, (c) =>
      c.query("UPDATE contrato_pedidos_custo SET situacao = 'aprovado' WHERE id = $1", [id]),
    );
    expect(r.rowCount).toBe(0);
    await como(["financeiro"], (c) =>
      c.query("UPDATE contrato_pedidos_custo SET situacao = 'aprovado' WHERE id = $1", [id]),
    );
    const { rows } = await dono().query(
      "SELECT situacao, decidido_por FROM contrato_pedidos_custo WHERE id = $1",
      [id],
    );
    expect(rows[0].situacao).toBe("aprovado");
    expect(rows[0].decidido_por).not.toBeNull();
  });

  it("não lança custo em outro contrato", async () => {
    const x = await cenario();
    await falhaCom(
      comSessao(x.hash, (c) =>
        c.query(
          `INSERT INTO contrato_pedidos_custo (contrato_id, descricao, valor, data_despesa)
           VALUES ($1, 'Intruso', 10, '2026-02-01')`,
          [x.outro],
        ),
      ),
      SEM_PERMISSAO,
    );
  });

  it("revogar derruba a sessão e impede novo login", async () => {
    const x = await cenario();
    await como(["financeiro"], (c) =>
      c.query("SELECT public.acesso_externo_revogar($1)", [x.acesso]),
    );
    const lista = await comSessao(x.hash, (c) => c.query("SELECT id FROM contratos"));
    expect(lista.rowCount).toBe(0);
    const { rows } = await runtime().query("SELECT * FROM public.usuario_entrar($1, $2)", [
      `oid-${x.email}`,
      x.email,
    ]);
    expect(rows[0].situacao).toBe("acesso_encerrado");
  });

  it("acesso vencido não vê nada", async () => {
    const x = await cenario();
    await dono().query("UPDATE contrato_acessos SET valido_ate = current_date - 1 WHERE id = $1", [
      x.acesso,
    ]);
    const lista = await comSessao(x.hash, (c) => c.query("SELECT id FROM contratos"));
    expect(lista.rowCount).toBe(0);
  });

  it("externo não vira perfil interno e e-mail interno não pode ser convidado", async () => {
    const x = await cenario();
    await falhaCom(
      dono().query("UPDATE usuarios SET perfis = '{financeiro}' WHERE id = $1", [x.usuarioId]),
      REGRA,
    );
    await falhaCom(
      como(["aprovador"], (c) =>
        c.query(
          "SELECT public.acesso_externo_convidar($1,'X',$2,current_date+5,false,false,false,false)",
          [x.contrato, "financeiro-test@teste.local"],
        ),
      ),
      SEM_PERMISSAO,
    );
  });

  describe("documentos (0021)", () => {
    const pasta = async () =>
      (
        await dono().query<{ id: string }>(
          `INSERT INTO pastas_sharepoint (caminho, tipo, graph_item_id) VALUES ($1, 'contratos', 'g') RETURNING id`,
          [`doc/${unico("p")}`],
        )
      ).rows[0]!.id;
    const inserir = (c: import("pg").PoolClient, contrato: string, pastaId: string) =>
      c.query<{ id: string }>(
        `INSERT INTO anexos (entidade, entidade_id, tipo_documento, pasta_id, graph_item_id,
                             nome_original, nome_armazenado, tamanho, sha256, mime)
         VALUES ('contrato', $1, 'DOCEXT', $2, $3, 'a.pdf', 'a.pdf', 10, $4, 'application/pdf')
         RETURNING id`,
        [contrato, pastaId, `g-${unico("a")}`, "c".repeat(64)],
      );

    it("com a permissão, envia e vê o que enviou; documento do contrato só com 'ver valores'", async () => {
      const x = await cenario({ documentos: true });
      const pastaId = await pasta();
      const meu = await comSessao(x.hash, (c) => inserir(c, x.contrato, pastaId));
      // documento enviado pelo financeiro (PDF do contrato)
      await como(["financeiro"], (c) => inserir(c, x.contrato, pastaId));
      const lista = await comSessao(x.hash, (c) =>
        c.query("SELECT id FROM anexos WHERE entidade = 'contrato'"),
      );
      expect(lista.rows.map((r) => r.id)).toEqual([meu.rows[0]!.id]);
    });

    it("com 'ver valores', também vê os documentos do contrato", async () => {
      const x = await cenario({ documentos: true, valores: true });
      const pastaId = await pasta();
      await comSessao(x.hash, (c) => inserir(c, x.contrato, pastaId));
      await como(["financeiro"], (c) => inserir(c, x.contrato, pastaId));
      const lista = await comSessao(x.hash, (c) =>
        c.query("SELECT id FROM anexos WHERE entidade = 'contrato'"),
      );
      expect(lista.rowCount).toBe(2);
    });

    it("sem a permissão, não envia", async () => {
      const x = await cenario({ documentos: false });
      const pastaId = await pasta();
      await falhaCom(
        comSessao(x.hash, (c) => inserir(c, x.contrato, pastaId)),
        SEM_PERMISSAO,
      );
    });

    it("não envia para outro contrato", async () => {
      const x = await cenario({ documentos: true });
      const pastaId = await pasta();
      await falhaCom(
        comSessao(x.hash, (c) => inserir(c, x.outro, pastaId)),
        SEM_PERMISSAO,
      );
    });

    it("cria só a pasta de contratos", async () => {
      const x = await cenario({ documentos: true });
      await comSessao(x.hash, (c) =>
        c.query(
          `INSERT INTO pastas_sharepoint (caminho, tipo, graph_item_id) VALUES ($1, 'contratos', 'g')`,
          [`ext/${unico("p")}`],
        ),
      );
      await falhaCom(
        comSessao(x.hash, (c) =>
          c.query(
            `INSERT INTO pastas_sharepoint (caminho, tipo, graph_item_id) VALUES ($1, 'folha', 'g')`,
            [`ext/${unico("q")}`],
          ),
        ),
        SEM_PERMISSAO,
      );
    });
  });
});
