import { describe, expect, it } from "vitest";
import { como, falhaCom, unico } from "./ajuda";

const CPF_VALIDO = "52998224725";
const CNPJ_VALIDO = "45723174000110";
const VIOLA_CHECK = "23514";

type Cliente = Parameters<Parameters<typeof como>[1]>[0];

const inserir = (c: Cliente, tipo: string | null, doc: string | null, mei = false) =>
  c.query(
    `INSERT INTO parceiros (tipo_pessoa, cpf_cnpj, razao_social, papel, mei)
     VALUES ($1, $2, $3, 'fornecedor', $4)`,
    [tipo, doc, `Parceiro ${unico("p")}`, mei],
  );

// Cada tentativa recusada fica na sua própria transação (a anterior seria abortada).
const recusa = (tipo: string | null, doc: string | null, mei = false) =>
  falhaCom(
    como(["financeiro"], (c) => inserir(c, tipo, doc, mei)),
    VIOLA_CHECK,
  );

describe("parceiros: MEI e cadastro incompleto (0010)", () => {
  it("MEI é pessoa com CNPJ", async () => {
    await como(["financeiro"], async (c) => {
      const { rows } = await c.query<{ mei: boolean }>(
        `INSERT INTO parceiros (tipo_pessoa, cpf_cnpj, razao_social, papel, mei)
         VALUES ('juridica', $1, 'MEI de teste', 'fornecedor', true) RETURNING mei`,
        [CNPJ_VALIDO],
      );
      expect(rows[0]!.mei).toBe(true);
    });
  });

  it("MEI com CPF é recusado", async () => {
    await recusa("fisica", CPF_VALIDO, true);
  });

  it("MEI sem documento é recusado", async () => {
    await recusa(null, null, true);
  });

  it("cadastro sem documento é aceito, e pode haver vários", async () => {
    await como(["financeiro"], async (c) => {
      await inserir(c, null, null);
      await inserir(c, null, null);
    });
  });

  it("tipo sem documento, ou documento sem tipo, é recusado", async () => {
    await recusa("fisica", null);
    await recusa(null, CPF_VALIDO);
  });

  it("documento informado continua precisando ser válido", async () => {
    await recusa("fisica", "11111111111");
  });
});
