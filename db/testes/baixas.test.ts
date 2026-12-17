import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { como, comSessao, criarSessao, dono, falhaCom, unico } from "./ajuda";

const EMB10 = "EMB10";
const EMB15 = "EMB15";
const EMB02 = "EMB02";
const VIOLA_CHECK = "23514";
const SEM_PERMISSAO = "42501";
type Cliente = Parameters<Parameters<typeof como>[1]>[0];

/** Conta de R$ 100,00 + conta bancária (sem conta contábil) + pasta do SharePoint de teste. */
async function cenario(competencia = "2026-12-01", vencimento = "2026-12-31") {
  const base = await como(["financeiro"], async (c) => {
    const p = await c.query<{ id: string }>(
      `INSERT INTO parceiros (razao_social, papel) VALUES ($1, 'fornecedor') RETURNING id`,
      [`Fornecedor ${unico("f")}`],
    );
    const k = await c.query<{ id: string }>(
      `INSERT INTO categorias (nome, tipo) VALUES ($1, 'despesa') RETURNING id`,
      [`Categoria ${unico("c")}`],
    );
    const t = await c.query<{ id: string }>(
      `INSERT INTO titulos (natureza, parceiro_id, descricao, categoria_id, competencia, vencimento, valor_bruto)
       VALUES ('pagar', $1, 'Conta a pagar', $2, $3, $4, 100) RETURNING id`,
      [p.rows[0]!.id, k.rows[0]!.id, competencia, vencimento],
    );
    const b = await c.query<{ id: string }>(
      `INSERT INTO contas_bancarias (nome, banco, tipo, data_corte)
       VALUES ($1, 'Banco Teste', 'corrente', '2026-01-01') RETURNING id`,
      [`Conta ${unico("b")}`],
    );
    return { titulo: t.rows[0]!.id, banco: b.rows[0]!.id };
  });
  const pasta = await dono().query<{ id: string }>(
    `INSERT INTO pastas_sharepoint (caminho, graph_item_id) VALUES ($1, 'g') RETURNING id`,
    [`teste/${unico("p")}`],
  );
  return { ...base, pasta: pasta.rows[0]!.id };
}

/** Comprovante (anexo) apontando para o id da baixa. */
const anexar = (c: Cliente, pasta: string, baixaId: string) =>
  c.query<{ id: string }>(
    `INSERT INTO anexos (entidade, entidade_id, tipo_documento, pasta_id, graph_item_id,
                         nome_original, nome_armazenado, tamanho, sha256, mime)
     VALUES ('baixa', $1, 'COMPROVANTE', $2, $3, 'c.pdf', 'c.pdf', 10, $4, 'application/pdf')
     RETURNING id`,
    [baixaId, pasta, `g-${randomUUID()}`, "a".repeat(64)],
  );

const baixar = async (
  c: Cliente,
  cen: { titulo: string; banco: string },
  anexo: string,
  baixaId: string,
  o: { principal?: string; juros?: string; data?: string } = {},
) =>
  c.query(
    `INSERT INTO baixas (id, titulo_id, data_efetiva, conta_bancaria_id, valor_principal, juros, comprovante_anexo_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      baixaId,
      cen.titulo,
      o.data ?? "2026-12-20",
      cen.banco,
      o.principal ?? "100.00",
      o.juros ?? "0",
      anexo,
    ],
  );

describe("baixas (0014)", () => {
  it("paga a conta com comprovante: título vira paga e o total soma juros", async () => {
    const cen = await cenario();
    const id = randomUUID();
    await como(["financeiro"], async (c) => {
      const a = await anexar(c, cen.pasta, id);
      await baixar(c, cen, a.rows[0]!.id, id, { juros: "5.50" });
    });
    const t = await dono().query("SELECT situacao FROM titulos WHERE id = $1", [cen.titulo]);
    expect(t.rows[0].situacao).toBe("paga");
    const b = await dono().query("SELECT valor_total FROM baixas WHERE id = $1", [id]);
    expect(b.rows[0].valor_total).toBe("105.50");
  });

  it("sem comprovante da própria baixa é recusada (EMB10)", async () => {
    const cen = await cenario();
    await falhaCom(
      como(["financeiro"], async (c) => {
        const a = await anexar(c, cen.pasta, randomUUID()); // anexo de OUTRA baixa
        await baixar(c, cen, a.rows[0]!.id, randomUUID());
      }),
      EMB10,
    );
  });

  it("valor principal diferente do líquido da conta é recusado", async () => {
    const cen = await cenario();
    const id = randomUUID();
    await falhaCom(
      como(["financeiro"], async (c) => {
        const a = await anexar(c, cen.pasta, id);
        await baixar(c, cen, a.rows[0]!.id, id, { principal: "90.00" });
      }),
      VIOLA_CHECK,
    );
  });

  it("não paga duas vezes a mesma conta", async () => {
    const cen = await cenario();
    const id = randomUUID();
    await como(["financeiro"], async (c) => {
      const a = await anexar(c, cen.pasta, id);
      await baixar(c, cen, a.rows[0]!.id, id);
    });
    const id2 = randomUUID();
    await falhaCom(
      como(["financeiro"], async (c) => {
        const a = await anexar(c, cen.pasta, id2);
        await baixar(c, cen, a.rows[0]!.id, id2);
      }),
      EMB15,
    );
  });

  it("só o financeiro baixa; ninguém altera nem exclui uma baixa", async () => {
    const cen = await cenario();
    const id = randomUUID();
    await como(["financeiro"], async (c) => {
      const a = await anexar(c, cen.pasta, id);
      await baixar(c, cen, a.rows[0]!.id, id);
    });
    // contador: mesmo com comprovante válido de outra pessoa, não há política de inclusão
    const cen2 = await cenario();
    const id2 = randomUUID();
    const anexo2 = await como(
      ["financeiro"],
      async (c) => (await anexar(c, cen2.pasta, id2)).rows[0]!.id,
    );
    await falhaCom(
      como(["contador"], (c) => baixar(c, cen2, anexo2, id2)),
      SEM_PERMISSAO,
    );
    // alterar e excluir: sem permissão na tabela
    await falhaCom(
      como(["financeiro"], (c) =>
        c.query("UPDATE baixas SET observacao = 'x' WHERE id = $1", [id]),
      ),
      SEM_PERMISSAO,
    );
    await falhaCom(
      como(["financeiro"], (c) => c.query("DELETE FROM baixas WHERE id = $1", [id])),
      SEM_PERMISSAO,
    );
    const { rows } = await dono().query("SELECT observacao FROM baixas WHERE id = $1", [id]);
    expect(rows).toHaveLength(1);
    expect(rows[0].observacao).toBeNull();
  });

  it("data de pagamento em competência fechada é recusada (EMB02)", async () => {
    const cen = await cenario();
    const comp = "2024-03-01";
    const fin = await criarSessao(["financeiro"], "fin-fecha-0014");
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
    const id = randomUUID();
    await falhaCom(
      como(["financeiro"], async (c) => {
        const a = await anexar(c, cen.pasta, id);
        await baixar(c, cen, a.rows[0]!.id, id, { data: "2024-03-15" });
      }),
      EMB02,
    );
  });
});
