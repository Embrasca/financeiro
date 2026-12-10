import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { como, comSessao, criarConta, criarSessao, dono, falhaCom, runtime, unico } from "./ajuda";

const randomHash = () => randomBytes(32).toString("hex");

const CNPJ_VALIDO = "11222333000181";
const CPF_VALIDO = "52998224725";

async function criarParceiro(doc = CNPJ_VALIDO, apelido?: string) {
  return como(
    ["financeiro"],
    async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO parceiros (tipo_pessoa, cpf_cnpj, razao_social, papel, banco, agencia, conta)
         VALUES ($1, $2, $3, 'fornecedor', '001', '1234', '99999-9') RETURNING id`,
        [doc.length === 11 ? "fisica" : "juridica", doc, `Parceiro ${unico("p")}`],
      );
      return rows[0]!.id;
    },
    apelido,
  );
}

describe("RLS por perfil", () => {
  it("sem sessão não lê nada e não grava nada", async () => {
    await criarConta();
    const linhas = await comSessao(
      null,
      async (c) => (await c.query("SELECT * FROM contas_contabeis")).rowCount,
    );
    expect(linhas).toBe(0);
    await falhaCom(
      comSessao(null, (c) =>
        c.query(`INSERT INTO centros_custo (codigo, nome) VALUES ('X1', 'Sem sessão')`),
      ),
      "42501",
    );
  });

  it("hash de sessão inventado não concede acesso", async () => {
    await criarConta();
    const linhas = await comSessao(
      "f".repeat(64),
      async (c) => (await c.query("SELECT * FROM contas_contabeis")).rowCount,
    );
    expect(linhas).toBe(0);
  });

  it("ti lê dados financeiros mas não grava", async () => {
    await criarConta();
    const n = await como(
      ["ti"],
      async (c) => (await c.query("SELECT * FROM contas_contabeis")).rowCount,
    );
    expect(n).toBeGreaterThan(0);
    await falhaCom(
      como(["ti"], (c) =>
        c.query(`INSERT INTO centros_custo (codigo, nome) VALUES ($1, 'TI')`, [unico("T")]),
      ),
      "42501",
    );
    await falhaCom(
      como(["ti"], (c) =>
        c.query(
          `INSERT INTO parceiros (tipo_pessoa, cpf_cnpj, razao_social, papel) VALUES ('fisica', $1, 'X', 'cliente')`,
          [CPF_VALIDO],
        ),
      ),
      "42501",
    );
  });

  it("plano de contas: só o contador inclui", async () => {
    await expect(criarConta()).resolves.toBeTruthy();
    for (const perfil of ["financeiro", "aprovador", "ti"] as const) {
      await falhaCom(
        como([perfil], (c) =>
          c.query(
            `INSERT INTO contas_contabeis (codigo_reduzido, classificacao, descricao, natureza, tipo)
             VALUES ($1, '8.1', 'Indevida', 'D', 'analitica')`,
            [unico("X")],
          ),
        ),
        "42501",
      );
    }
  });

  it("parceiros: financeiro inclui; aprovador e contador não", async () => {
    await expect(criarParceiro()).resolves.toBeTruthy();
    for (const perfil of ["aprovador", "contador"] as const) {
      await falhaCom(
        como([perfil], (c) =>
          c.query(
            `INSERT INTO parceiros (tipo_pessoa, cpf_cnpj, razao_social, papel) VALUES ('fisica', $1, 'X', 'cliente')`,
            [CPF_VALIDO],
          ),
        ),
        "42501",
      );
    }
  });

  it("auditoria: visível a aprovador, contador e ti; invisível ao financeiro", async () => {
    await criarConta();
    for (const perfil of ["aprovador", "contador", "ti"] as const) {
      const n = await como(
        [perfil],
        async (c) => (await c.query("SELECT 1 FROM auditoria LIMIT 1")).rowCount,
      );
      expect(n, perfil).toBe(1);
    }
    const n = await como(
      ["financeiro"],
      async (c) => (await c.query("SELECT 1 FROM auditoria")).rowCount,
    );
    expect(n).toBe(0);
  });

  it("sessões não são legíveis diretamente pelo runtime", async () => {
    await falhaCom(
      como(["ti"], (c) => c.query("SELECT * FROM sessoes")),
      "42501",
    );
  });
});

describe("Sem exclusão", () => {
  it("runtime não tem DELETE em tabelas de negócio", async () => {
    const id = await criarParceiro("04252011000110");
    for (const tabela of [
      "parceiros",
      "contas_contabeis",
      "centros_custo",
      "periodos",
      "anexos",
      "auditoria",
    ]) {
      await falhaCom(
        como(["financeiro", "contador", "aprovador"], (c) =>
          c.query(`DELETE FROM ${tabela} WHERE id = $1`, [id]),
        ),
        "42501",
      );
    }
  });

  it("nem o dono consegue excluir (trigger)", async () => {
    const id = await criarParceiro("33000167000101");
    await falhaCom(dono().query("DELETE FROM parceiros WHERE id = $1", [id]), "EMB01");
    await falhaCom(dono().query("TRUNCATE parceiros CASCADE"), "EMB01");
  });
});

describe("Auditoria somente inclusão", () => {
  it("inclusão e alteração geram registro com o usuário da sessão", async () => {
    const { hash, usuarioId } = await criarSessao(["financeiro", "contador"], "auditado");
    const id = await comSessao(hash, async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO centros_custo (codigo, nome) VALUES ($1, 'Projeto A') RETURNING id`,
        [unico("CC")],
      );
      await c.query(`UPDATE centros_custo SET nome = 'Projeto A2' WHERE id = $1`, [rows[0]!.id]);
      return rows[0]!.id;
    });
    const { rows } = await dono().query(
      `SELECT acao, usuario_id, ip, antes->>'nome' AS antes, depois->>'nome' AS depois
       FROM auditoria WHERE entidade = 'centros_custo' AND entidade_id = $1 ORDER BY criado_em, acao DESC`,
      [id],
    );
    expect(rows.map((r) => r.acao)).toEqual(["inclusao", "alteracao"]);
    expect(rows.every((r) => r.usuario_id === usuarioId && r.ip === "127.0.0.1")).toBe(true);
    expect(rows[1]).toMatchObject({ antes: "Projeto A", depois: "Projeto A2" });
  });

  it("runtime não altera nem exclui auditoria; dono também não", async () => {
    await falhaCom(
      como(["ti"], (c) => c.query("UPDATE auditoria SET acao = 'x'")),
      "42501",
    );
    await falhaCom(
      como(["ti"], (c) => c.query("DELETE FROM auditoria")),
      "42501",
    );
    await falhaCom(dono().query("UPDATE auditoria SET acao = 'x'"), "EMB08");
    await falhaCom(dono().query("DELETE FROM auditoria"), "EMB08");
    await falhaCom(dono().query("TRUNCATE auditoria"), "EMB08");
  });

  it("runtime não insere auditoria em nome de outro usuário", async () => {
    const outro = await criarSessao(["financeiro"], "outro-usuario");
    await falhaCom(
      como(["ti"], (c) =>
        c.query(`INSERT INTO auditoria (acao, entidade, usuario_id) VALUES ('forjado', 'x', $1)`, [
          outro.usuarioId,
        ]),
      ),
      "42501",
    );
  });
});

describe("Sessões", () => {
  it("expira após 30 minutos sem uso", async () => {
    const { hash } = await criarSessao(["financeiro"], "inativo");
    await dono().query(
      "UPDATE sessoes SET ultimo_uso_em = now() - interval '31 minutes' WHERE id_hash = $1",
      [hash],
    );
    const { rows } = await runtime().query("SELECT * FROM sessao_validar($1)", [hash]);
    expect(rows).toHaveLength(0);
    const { rows: s } = await dono().query(
      "SELECT motivo_encerramento FROM sessoes WHERE id_hash = $1",
      [hash],
    );
    expect(s[0]!.motivo_encerramento).toBe("inatividade");
  });

  it("expira após 10 horas mesmo em uso", async () => {
    const { hash } = await criarSessao(["financeiro"], "maratona");
    await dono().query(
      "UPDATE sessoes SET expira_absoluta_em = now() - interval '1 second' WHERE id_hash = $1",
      [hash],
    );
    expect((await runtime().query("SELECT * FROM sessao_validar($1)", [hash])).rows).toHaveLength(
      0,
    );
    const n = await comSessao(
      hash,
      async (c) => (await c.query("SELECT * FROM contas_contabeis")).rowCount,
    );
    expect(n).toBe(0);
  });

  it("perfil técnico 'sistema' não pode ser atribuído a pessoas", async () => {
    await falhaCom(
      dono().query(
        "SELECT usuario_definir_pelo_dono('p@t.local', 'P', '{sistema}'::perfil[], false)",
      ),
      "22023",
    );
  });
});

describe("Acesso cadastrado no sistema (D36)", () => {
  const entrar = (oid: string, email: string) =>
    runtime()
      .query<{ usuario_id: string | null; situacao: string }>(
        "SELECT * FROM usuario_entrar($1, $2)",
        [oid, email],
      )
      .then((r) => r.rows[0]!);

  it("conta Microsoft válida sem cadastro não entra", async () => {
    expect(await entrar(unico("oid-"), `${unico("ninguem")}@embrasca.com.br`)).toEqual({
      usuario_id: null,
      situacao: "nao_cadastrado",
    });
    expect((await entrar(unico("oid-"), "")).situacao).toBe("nao_cadastrado");
  });

  it("cadastro pelo e-mail é vinculado ao oid no primeiro login; depois vale o oid", async () => {
    const { hash } = await criarSessao([], unico("adm"), { administrador: true });
    const email = `${unico("contador")}@Embrasca.com.br`;
    const id = await comSessao(hash, async (c) => {
      const { rows } = await c.query<{ id: string }>(
        "SELECT usuario_cadastrar($1, 'Contador', '{contador}'::perfil[], false) AS id",
        [email],
      );
      return rows[0]!.id;
    });
    const oid = unico("oid-");
    expect(await entrar(oid, email.toLowerCase())).toEqual({ usuario_id: id, situacao: "ok" });
    // Mesmo oid, e-mail diferente no token: continua sendo a mesma pessoa.
    expect(await entrar(oid, "outro@embrasca.com.br")).toEqual({ usuario_id: id, situacao: "ok" });
    // Outra conta Microsoft com o mesmo e-mail não "toma" o cadastro.
    expect((await entrar(unico("oid-"), email)).situacao).toBe("outra_conta");
    // Perfis vêm do cadastro.
    const sessao = randomHash();
    await runtime().query("SELECT sessao_criar($1, $2, null, null)", [id, sessao]);
    const v = await runtime().query("SELECT perfis FROM sessao_validar($1)", [sessao]);
    expect(v.rows[0].perfis).toEqual(["contador"]);
  });

  it("desativar ou tirar todos os perfis encerra as sessões e bloqueia o login", async () => {
    const { hash: adm } = await criarSessao([], unico("adm"), { administrador: true });
    const apelido = unico("fin");
    const { hash, usuarioId } = await criarSessao(["financeiro"], apelido);
    const alterar = (perfis: string, ativo: boolean) =>
      comSessao(adm, (c) =>
        c.query("SELECT usuario_alterar($1, $2, 'F', $3::perfil[], false, $4)", [
          usuarioId,
          `${apelido}@teste.local`,
          perfis,
          ativo,
        ]),
      );
    await alterar("{}", true);
    expect((await runtime().query("SELECT * FROM sessao_validar($1)", [hash])).rows).toHaveLength(
      0,
    );
    expect((await entrar(`teste-${apelido}`, "")).situacao).toBe("sem_perfil");
    await falhaCom(
      runtime().query("SELECT sessao_criar($1, $2, null, null)", [usuarioId, randomHash()]),
      "42501",
    );
    await alterar("{financeiro}", false);
    expect((await entrar(`teste-${apelido}`, "")).situacao).toBe("inativo");
  });

  it("só o administrador cadastra e altera; nenhum perfil financeiro (nem a TI) consegue", async () => {
    for (const p of ["financeiro", "aprovador", "contador", "ti"] as const) {
      await falhaCom(
        como([p], (c) =>
          c.query("SELECT usuario_cadastrar($1, 'X', '{aprovador}'::perfil[], true)", [
            `${unico("x")}@embrasca.com.br`,
          ]),
        ),
        "EMB12",
      );
    }
    // E ninguém escreve direto na tabela.
    await falhaCom(
      como(["ti"], (c) => c.query("UPDATE usuarios SET administrador = true")),
      "42501",
    );
    // A função do dono não é executável pela aplicação.
    await falhaCom(
      runtime().query("SELECT usuario_definir_pelo_dono('a@b.com', 'A', '{}'::perfil[], true)"),
      "42501",
    );
  });

  it("administrador não tira o próprio acesso nem cadastra e-mail inválido ou repetido", async () => {
    const apelido = unico("adm");
    const { hash, usuarioId } = await criarSessao([], apelido, { administrador: true });
    await falhaCom(
      comSessao(hash, (c) =>
        c.query("SELECT usuario_alterar($1, $2, 'A', '{}'::perfil[], false, true)", [
          usuarioId,
          `${apelido}@teste.local`,
        ]),
      ),
      "EMB13",
    );
    await falhaCom(
      comSessao(hash, (c) =>
        c.query("SELECT usuario_cadastrar('sem-arroba', 'X', '{}'::perfil[], false)"),
      ),
      "EMB13",
    );
    await falhaCom(
      comSessao(hash, (c) =>
        c.query("SELECT usuario_cadastrar($1, 'X', '{}'::perfil[], false)", [
          `${apelido.toUpperCase()}@teste.local`,
        ]),
      ),
      "23505",
    );
  });

  it("administrador sem perfil financeiro entra mas não lê dados financeiros", async () => {
    const { hash, situacao } = await criarSessao([], unico("adm"), { administrador: true });
    expect(situacao).toBe("ok");
    const v = await runtime().query("SELECT perfis FROM sessao_validar($1)", [hash]);
    expect(v.rows[0].perfis).toEqual(["administrador"]);
    const n = await comSessao(
      hash,
      async (c) => (await c.query("SELECT * FROM contas_contabeis")).rowCount,
    );
    expect(n).toBe(0);
  });

  it("desvincular libera o e-mail para a nova conta Microsoft", async () => {
    const { hash: adm } = await criarSessao([], unico("adm"), { administrador: true });
    const apelido = unico("rec");
    const { usuarioId } = await criarSessao(["contador"], apelido);
    const email = `${apelido}@teste.local`;
    expect((await entrar(unico("nova-conta-"), email)).situacao).toBe("outra_conta");
    await comSessao(adm, (c) => c.query("SELECT usuario_desvincular($1)", [usuarioId]));
    expect(await entrar(unico("nova-conta-"), email)).toEqual({
      usuario_id: usuarioId,
      situacao: "ok",
    });
  });
});

describe("Regras de cadastro no banco", () => {
  it("categoria exige conta analítica e ativa", async () => {
    const sintetica = await criarConta({ tipo: "sintetica" });
    const inativa = await criarConta({ ativa: false });
    for (const conta of [sintetica, inativa]) {
      await falhaCom(
        como(["contador"], (c) =>
          c.query(
            `INSERT INTO categorias (nome, tipo, conta_contabil_id) VALUES ($1, 'despesa', $2)`,
            [unico("Cat"), conta],
          ),
        ),
        "EMB04",
      );
    }
    const boa = await criarConta();
    await expect(
      como(["financeiro"], (c) =>
        c.query(
          `INSERT INTO categorias (nome, tipo, conta_contabil_id) VALUES ($1, 'despesa', $2)`,
          [unico("Cat"), boa],
        ),
      ),
    ).resolves.toBeTruthy();
  });

  it("categoria sem conta fica pendente (0009); TI cadastra; aprovador não", async () => {
    await expect(
      como(["ti"], (c) =>
        c.query(`INSERT INTO categorias (nome, tipo) VALUES ($1, 'despesa')`, [unico("Cat")]),
      ),
    ).resolves.toBeTruthy();
    await falhaCom(
      como(["aprovador"], (c) =>
        c.query(`INSERT INTO categorias (nome, tipo) VALUES ($1, 'despesa')`, [unico("Cat")]),
      ),
      "42501",
    );
  });

  it("CPF/CNPJ inválido é recusado; CNPJ alfanumérico válido é aceito", async () => {
    await falhaCom(criarParceiro("11222333000180"), "23514");
    await falhaCom(criarParceiro("11111111111"), "23514");
    await expect(criarParceiro("12ABC34501DE35")).resolves.toBeTruthy();
  });

  it("alteração bancária gera histórico e alerta; quem alterou não confirma", async () => {
    const { hash: hFin, usuarioId: fin } = await criarSessao(
      ["financeiro", "aprovador"],
      "fin-apr",
    );
    const id = await comSessao(hFin, async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO parceiros (tipo_pessoa, cpf_cnpj, razao_social, papel, pix_tipo, pix_chave)
         VALUES ('fisica', '39053344705', 'Fornecedor PIX', 'fornecedor', 'email', 'antigo@x.com') RETURNING id`,
      );
      await c.query(`UPDATE parceiros SET pix_chave = 'golpe@x.com' WHERE id = $1`, [rows[0]!.id]);
      return rows[0]!.id;
    });
    const { rows: p } = await dono().query(
      "SELECT dados_bancarios_alterados_por FROM parceiros WHERE id = $1",
      [id],
    );
    expect(p[0]!.dados_bancarios_alterados_por).toBe(fin);
    const { rows: h } = await dono().query(
      "SELECT id, antes->>'pix_chave' AS antes, depois->>'pix_chave' AS depois FROM parceiros_historico_bancario WHERE parceiro_id = $1",
      [id],
    );
    expect(h[0]).toMatchObject({ antes: "antigo@x.com", depois: "golpe@x.com" });
    const { rowCount } = await dono().query(
      "SELECT 1 FROM alertas WHERE tipo = 'dados_bancarios_alterados' AND entidade_id = $1",
      [id],
    );
    expect(rowCount).toBe(1);
    // A mesma pessoa (que também é aprovadora) não pode confirmar.
    await falhaCom(
      comSessao(hFin, (c) =>
        c.query("UPDATE parceiros_historico_bancario SET confirmado_por = $2 WHERE id = $1", [
          h[0]!.id,
          fin,
        ]),
      ),
      "EMB06",
    );
    // Outro aprovador confirma.
    await como(["aprovador"], (c) =>
      c.query("UPDATE parceiros_historico_bancario SET confirmado_em = now() WHERE id = $1", [
        h[0]!.id,
      ]),
    );
    const { rows: conf } = await dono().query(
      "SELECT confirmado_por IS NOT NULL AS ok FROM parceiros_historico_bancario WHERE id = $1",
      [h[0]!.id],
    );
    expect(conf[0]!.ok).toBe(true);
  });

  it("ti altera limite de aprovação (gera alerta) mas não contas contábeis padrão", async () => {
    await como(["ti"], (c) =>
      c.query(
        `UPDATE configuracoes SET valor = '"5000.00"' WHERE chave = 'aprovacao.limite_valor'`,
      ),
    );
    const { rowCount } = await dono().query(
      "SELECT 1 FROM alertas WHERE tipo = 'limite_aprovacao_alterado'",
    );
    expect(rowCount).toBeGreaterThan(0);
    const n = await como(
      ["ti"],
      async (c) =>
        (
          await c.query(
            `UPDATE configuracoes SET valor = '"x"' WHERE chave = 'contabil.conta_clientes'`,
          )
        ).rowCount,
    );
    expect(n).toBe(0);
  });
});

describe("Períodos", () => {
  async function criarPeriodo(comp: string) {
    return como(["financeiro"], async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO periodos (competencia) VALUES ($1) RETURNING id`,
        [comp],
      );
      return rows[0]!.id;
    });
  }

  it("fluxo completo: iniciar, aprovar (outra pessoa), reabrir com justificativa", async () => {
    const id = await criarPeriodo("2026-01-01");
    const fin = await criarSessao(["financeiro"], "fin-fecha");
    await comSessao(fin.hash, (c) =>
      c.query(`UPDATE periodos SET situacao = 'em_fechamento' WHERE id = $1`, [id]),
    );

    // ti e financeiro não aprovam
    for (const p of ["ti", "financeiro"] as const) {
      const r = como(
        [p],
        async (c) =>
          (await c.query(`UPDATE periodos SET situacao = 'fechado' WHERE id = $1`, [id])).rowCount,
      );
      if (p === "ti") expect(await r).toBe(0);
      else await falhaCom(r, "EMB12");
    }
    await como(["aprovador"], (c) =>
      c.query(`UPDATE periodos SET situacao = 'fechado' WHERE id = $1`, [id]),
    );
    const { rows } = await dono().query(
      "SELECT situacao, fechado_por FROM periodos WHERE id = $1",
      [id],
    );
    expect(rows[0]!.situacao).toBe("fechado");
    expect(
      await dono()
        .query("SELECT periodo_aberto('2026-01-15') AS a")
        .then((r) => r.rows[0]!.a),
    ).toBe(false);

    // Reabrir sem justificativa: recusado
    await falhaCom(
      como(["contador"], (c) =>
        c.query(`UPDATE periodos SET situacao = 'aberto' WHERE id = $1`, [id]),
      ),
      "EMB07",
    );
    // Justificativa curta: recusada
    await falhaCom(
      como(["contador"], (c) =>
        c.query(
          `INSERT INTO periodos_reaberturas (periodo_id, justificativa) VALUES ($1, 'curta')`,
          [id],
        ),
      ),
      "23514",
    );
    // Financeiro não reabre
    await falhaCom(
      como(["financeiro"], (c) =>
        c.query(`INSERT INTO periodos_reaberturas (periodo_id, justificativa) VALUES ($1, $2)`, [
          id,
          "Ajuste de provisão solicitado pelo escritório contábil",
        ]),
      ),
      "42501",
    );
    // Contador reabre com justificativa na mesma transação
    await como(["contador"], async (c) => {
      await c.query(
        `INSERT INTO periodos_reaberturas (periodo_id, justificativa) VALUES ($1, $2)`,
        [id, "Ajuste de provisão solicitado pelo escritório contábil"],
      );
      await c.query(`UPDATE periodos SET situacao = 'aberto' WHERE id = $1`, [id]);
    });
    const { rows: depois } = await dono().query("SELECT situacao FROM periodos WHERE id = $1", [
      id,
    ]);
    expect(depois[0]!.situacao).toBe("aberto");
    const { rowCount } = await dono().query(
      "SELECT 1 FROM alertas WHERE tipo = 'periodo_reaberto' AND entidade_id = $1",
      [id],
    );
    expect(rowCount).toBe(1);
  });

  it("quem iniciou o fechamento não aprova", async () => {
    const id = await criarPeriodo("2026-02-01");
    const ambos = await criarSessao(["financeiro", "aprovador"], "inicia-e-aprova");
    await comSessao(ambos.hash, (c) =>
      c.query(`UPDATE periodos SET situacao = 'em_fechamento' WHERE id = $1`, [id]),
    );
    await falhaCom(
      comSessao(ambos.hash, (c) =>
        c.query(`UPDATE periodos SET situacao = 'fechado' WHERE id = $1`, [id]),
      ),
      "EMB06",
    );
  });

  it("não pula de aberto para fechado nem nasce fechado", async () => {
    const id = await criarPeriodo("2026-03-01");
    await falhaCom(
      como(["aprovador"], (c) =>
        c.query(`UPDATE periodos SET situacao = 'fechado' WHERE id = $1`, [id]),
      ),
      "EMB07",
    );
    await falhaCom(
      como(["financeiro"], (c) =>
        c.query(`INSERT INTO periodos (competencia, situacao) VALUES ('2026-04-01', 'fechado')`),
      ),
      "EMB07",
    );
  });
});

describe("Limite de tentativas (0006)", () => {
  it("conta por chave e recusa acima do máximo; tabela não é acessível diretamente", async () => {
    const chave = unico("LIMITE_LOGIN:1.2.3.");
    const consumir = async () =>
      (await runtime().query("SELECT limite_consumir($1, 3, 60) AS ok", [chave])).rows[0].ok;
    expect([await consumir(), await consumir(), await consumir()]).toEqual([true, true, true]);
    expect(await consumir()).toBe(false);
    expect(
      (await runtime().query("SELECT limite_consumir($1, 3, 60) AS ok", [unico("outra")])).rows[0]
        .ok,
    ).toBe(true);
    await falhaCom(runtime().query("SELECT * FROM limites_requisicao"), "42501");
  });
});
