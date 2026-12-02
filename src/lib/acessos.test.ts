import { describe, expect, it } from "vitest";
import { explicarMotivo } from "./acessos";

describe("explicação dos motivos de falha de login", () => {
  it("traduz os motivos registrados pelo /auth/callback", () => {
    for (const m of [
      "provedor:access_denied",
      "provedor:interaction_required",
      "state_invalido",
      "sem_mfa",
      "sem_funcao_atribuida",
      "troca_de_codigo_falhou",
      "token_invalido:ERR_JWT_EXPIRED",
      "nonce_divergente",
      "tenant_divergente",
      "erro_interno",
    ]) {
      const e = explicarMotivo(m);
      expect(e?.texto, m).toBeTruthy();
      expect(e?.texto, m).not.toBe(m);
    }
    expect(explicarMotivo(null)).toBeNull();
    expect(explicarMotivo("sem_funcao_atribuida")?.acao).toContain("atribua uma função");
  });
});
