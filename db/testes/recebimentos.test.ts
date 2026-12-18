import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { como, dono, falhaCom, unico } from "./ajuda";

const VIOLA_CHECK = "23514";
const SEM_PERMISSAO = "42501";
const EMB14 = "EMB14";
type Cliente = Parameters<Parameters<typeof como>[1]>[0];

/** Conta a receber de R$ 1.000,00 e uma conta bancária. */
async function cenario(natureza: "receber" | "pagar" = "receber") {
  return como(["financeiro"], async (c) => {
    const p = await c.query<{ id: string }>(
      `INSERT INTO parceiros (razao_social, papel) VALUES ($1, 'ambos') RETURNING id`,
      [`Parceiro ${unico("p")}`],
    );
    const k = await c.query<{ id: string }>(
      `INSERT INTO categorias (nome, tipo) VALUES ($1, $2::tipo_categoria) RETURNING id`,
      [`Cat ${unico("c")}`, natureza === "receber" ? "receita" : "despesa"],
    );
    const t = await c.query<{ id: string }>(
      `INSERT INTO titulos (natureza, parceiro_id, descricao, categoria_id, competencia, vencimento, valor_bruto)
       VALUES ($1::natureza_titulo, $2, 'Conta de teste', $3, '2026-12-01', '2026-12-31', 1000) RETURNING id`,
      [natureza, p.rows[0]!.id, k.rows[0]!.id],
    );
    const b = await c.query<{ id: string }>(
      `INSERT INTO contas_bancarias (nome, banco, tipo, data_corte)
       VALUES ($1, 'Banco Teste', 'corrente', '2026-01-01') RETURNING id`,
      [`Conta ${unico("b")}`],
    );
    return { titulo: t.rows[0]!.id, banco: b.rows[0]!.id };
  });
}

const receber = (
  c: Cliente,
  cen: { titulo: string; banco: string },
  principal: string,
  extra: { retencoes?: string; juros?: string } = {},
) =>
  c.query<{ id: string }>(
    `INSERT INTO baixas (id, titulo_id, data_efetiva, conta_bancaria_id, valor_principal, retencoes, juros)
     VALUES ($1, $2, '2026-12-20', $3, $4, $5, $6) RETURNING id`,
    [randomUUID(), cen.titulo, cen.banco, principal, extra.retencoes ?? "0", extra.juros ?? "0"],
  );

const situacao = async (titulo: string) =>
  (await dono().query("SELECT situacao FROM titulos WHERE id = $1", [titulo])).rows[0].situacao;

describe("recebimentos (0022)", () => {
  it("recebimento parcial sem comprovante: a conta segue prevista até quitar", async () => {
    const cen = await cenario();
    await como(["financeiro"], (c) => receber(c, cen, "400.00"));
    expect(await situacao(cen.titulo)).toBe("prevista");
    await como(["financeiro"], (c) => receber(c, cen, "600.00"));
    expect(await situacao(cen.titulo)).toBe("paga");
  });

  it("não aceita receber mais que o saldo", async () => {
    const cen = await cenario();
    await como(["financeiro"], (c) => receber(c, cen, "400.00"));
    await falhaCom(
      como(["financeiro"], (c) => receber(c, cen, "700.00")),
      VIOLA_CHECK,
    );
  });

  it("retenção quita a conta, mas só o restante entra no caixa", async () => {
    const cen = await cenario();
    await como(["financeiro"], (c) => receber(c, cen, "1000.00", { retencoes: "150.00" }));
    const { rows } = await dono().query(
      "SELECT valor_total::text AS total, valor_caixa::text AS caixa FROM baixas WHERE titulo_id = $1",
      [cen.titulo],
    );
    expect(rows[0]).toEqual({ total: "1000.00", caixa: "850.00" });
    expect(await situacao(cen.titulo)).toBe("paga");
  });

  it("retenção maior que o valor recebido é recusada", async () => {
    const cen = await cenario();
    await falhaCom(
      como(["financeiro"], (c) => receber(c, cen, "100.00", { retencoes: "150.00" })),
      VIOLA_CHECK,
    );
  });

  it("estorno reabre a conta e a baixa deixa de contar", async () => {
    const cen = await cenario();
    const baixa = await como(["financeiro"], (c) => receber(c, cen, "1000.00"));
    expect(await situacao(cen.titulo)).toBe("paga");
    await como(["financeiro"], (c) =>
      c.query("INSERT INTO baixa_estornos (baixa_id, motivo) VALUES ($1, 'lançado por engano')", [
        baixa.rows[0]!.id,
      ]),
    );
    expect(await situacao(cen.titulo)).toBe("prevista");
    const ativas = await dono().query(
      "SELECT count(*)::int AS n FROM baixas_ativas WHERE titulo_id = $1",
      [cen.titulo],
    );
    expect(ativas.rows[0].n).toBe(0);
    // depois do estorno dá para receber de novo
    await como(["financeiro"], (c) => receber(c, cen, "1000.00"));
    expect(await situacao(cen.titulo)).toBe("paga");
  });

  it("estornar um de dois recebimentos mantém o outro", async () => {
    const cen = await cenario();
    const a = await como(["financeiro"], (c) => receber(c, cen, "300.00"));
    await como(["financeiro"], (c) => receber(c, cen, "700.00"));
    expect(await situacao(cen.titulo)).toBe("paga");
    await como(["financeiro"], (c) =>
      c.query("INSERT INTO baixa_estornos (baixa_id, motivo) VALUES ($1, 'valor errado')", [
        a.rows[0]!.id,
      ]),
    );
    expect(await situacao(cen.titulo)).toBe("prevista");
    const { rows } = await dono().query(
      "SELECT sum(valor_principal)::text AS s FROM baixas_ativas WHERE titulo_id = $1",
      [cen.titulo],
    );
    expect(rows[0].s).toBe("700.00");
  });

  it("estorno exige motivo e só o financeiro faz", async () => {
    const cen = await cenario();
    const baixa = await como(["financeiro"], (c) => receber(c, cen, "1000.00"));
    await falhaCom(
      como(["financeiro"], (c) =>
        c.query("INSERT INTO baixa_estornos (baixa_id, motivo) VALUES ($1, 'x')", [
          baixa.rows[0]!.id,
        ]),
      ),
      VIOLA_CHECK,
    );
    await falhaCom(
      como(["aprovador"], (c) =>
        c.query("INSERT INTO baixa_estornos (baixa_id, motivo) VALUES ($1, 'motivo válido')", [
          baixa.rows[0]!.id,
        ]),
      ),
      SEM_PERMISSAO,
    );
  });

  it("estorno não vale para conta a pagar", async () => {
    const cen = await cenario("pagar");
    const pasta = await dono().query<{ id: string }>(
      `INSERT INTO pastas_sharepoint (caminho, graph_item_id) VALUES ($1, 'g') RETURNING id`,
      [`teste/${unico("p")}`],
    );
    const id = randomUUID();
    await como(["financeiro"], async (c) => {
      const a = await c.query<{ id: string }>(
        `INSERT INTO anexos (entidade, entidade_id, tipo_documento, pasta_id, graph_item_id,
                             nome_original, nome_armazenado, tamanho, sha256, mime)
         VALUES ('baixa', $1, 'COMPROVANTE', $2, $3, 'c.pdf', 'c.pdf', 10, $4, 'application/pdf')
         RETURNING id`,
        [id, pasta.rows[0]!.id, `g-${randomUUID()}`, "d".repeat(64)],
      );
      await c.query(
        `INSERT INTO baixas (id, titulo_id, data_efetiva, conta_bancaria_id, valor_principal, comprovante_anexo_id)
         VALUES ($1, $2, '2026-12-20', $3, 1000, $4)`,
        [id, cen.titulo, cen.banco, a.rows[0]!.id],
      );
    });
    await falhaCom(
      como(["financeiro"], (c) =>
        c.query("INSERT INTO baixa_estornos (baixa_id, motivo) VALUES ($1, 'tentativa')", [id]),
      ),
      EMB14,
    );
  });

  it("conta a pagar continua exigindo comprovante", async () => {
    const cen = await cenario("pagar");
    await falhaCom(
      como(["financeiro"], (c) => receber(c, cen, "1000.00")),
      "EMB10",
    );
  });

  it("não dá para reduzir o valor da conta abaixo do já recebido", async () => {
    const cen = await cenario();
    await como(["financeiro"], (c) => receber(c, cen, "400.00"));
    await falhaCom(
      como(["financeiro"], (c) =>
        c.query("UPDATE titulos SET valor_bruto = 300 WHERE id = $1", [cen.titulo]),
      ),
      "EMB15",
    );
  });
});
