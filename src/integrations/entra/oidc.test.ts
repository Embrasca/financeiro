import { exportJWK, generateKeyPair, SignJWT, createLocalJWKSet } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { FalhaLogin, lerEstado, verificarIdToken, type OpcoesVerificacao } from "./oidc.server";

const TENANT = "11111111-1111-1111-1111-111111111111";
const CLIENT = "22222222-2222-2222-2222-222222222222";
const G = { financeiro: "g-fin", aprovador: "g-apr", contador: "g-cont", ti: "g-ti" };

let chave: CryptoKey;
let outra: CryptoKey;
let opcoes: OpcoesVerificacao;

beforeAll(async () => {
  process.env.SESSION_SECRET = "s".repeat(40);
  const par = await generateKeyPair("RS256");
  chave = par.privateKey;
  outra = (await generateKeyPair("RS256")).privateKey;
  const jwk = { ...(await exportJWK(par.publicKey)), kid: "k1", alg: "RS256" };
  opcoes = {
    tenant: TENANT,
    clientId: CLIENT,
    nonce: "n-123",
    jwks: createLocalJWKSet({ keys: [jwk] }),
    grupos: G,
  };
});

async function token(
  claims: Record<string, unknown> = {},
  o: { chave?: CryptoKey; exp?: string } = {},
) {
  return new SignJWT({
    nonce: "n-123",
    oid: "oid-1",
    tid: TENANT,
    name: "Ana Souza",
    preferred_username: "ana@embrasca.com.br",
    groups: ["g-fin", "outro"],
    ...claims,
  })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer((claims.iss as string) ?? `https://login.microsoftonline.com/${TENANT}/v2.0`)
    .setAudience((claims.aud as string) ?? CLIENT)
    .setIssuedAt()
    .setExpirationTime(o.exp ?? "10m")
    .sign(o.chave ?? chave);
}

async function motivo(p: Promise<unknown>) {
  try {
    await p;
    return "aceito";
  } catch (e) {
    return e instanceof FalhaLogin ? e.motivo : String(e);
  }
}

describe("verificação do ID token do Entra ID", () => {
  it("aceita token válido e mapeia grupos para perfis", async () => {
    const id = await verificarIdToken(await token(), opcoes);
    expect(id).toMatchObject({
      oid: "oid-1",
      nome: "Ana Souza",
      email: "ana@embrasca.com.br",
      perfis: ["financeiro"],
    });
  });
  it("vários grupos somam perfis", async () => {
    const id = await verificarIdToken(await token({ groups: ["g-cont", "G-APR"] }), opcoes);
    expect(id.perfis).toEqual(["aprovador", "contador"]);
  });
  it("sem grupo conhecido → nenhum perfil", async () => {
    expect((await verificarIdToken(await token({ groups: [] }), opcoes)).perfis).toEqual([]);
  });
  it.each([
    ["assinatura de outra chave", () => token({}, { chave: outra }), "token_invalido"],
    [
      "emissor de outro tenant",
      () => token({ iss: "https://login.microsoftonline.com/outro/v2.0" }),
      "token_invalido",
    ],
    ["audiência de outro app", () => token({ aud: "outro-app" }), "token_invalido"],
    ["expirado", () => token({}, { exp: "-5m" }), "token_invalido"],
    ["nonce divergente", () => token({ nonce: "x" }), "nonce_divergente"],
    ["tid divergente", () => token({ tid: "outro" }), "tenant_divergente"],
    ["amr sem mfa", () => token({ amr: ["pwd"] }), "sem_mfa"],
    [
      "excesso de grupos",
      () => token({ groups: undefined, _claim_names: { groups: "src1" } }),
      "excesso_de_grupos",
    ],
  ])("recusa: %s", async (_nome, gerar, esperado) => {
    const recebido = await motivo(verificarIdToken(await gerar(), opcoes));
    expect(recebido.startsWith(esperado), recebido).toBe(true);
  });
  it("aceita amr com mfa", async () => {
    await expect(
      verificarIdToken(await token({ amr: ["pwd", "mfa"] }), opcoes),
    ).resolves.toBeTruthy();
  });
});

describe("cookie temporário do OIDC", () => {
  it("recusa cookie adulterado", async () => {
    const corpo = btoa(JSON.stringify({ state: "a", verifier: "b", nonce: "c" })).replace(
      /=+$/,
      "",
    );
    expect(await lerEstado(`${corpo}.${"0".repeat(64)}`)).toBeNull();
    expect(await lerEstado("lixo")).toBeNull();
    expect(await lerEstado(undefined)).toBeNull();
  });
});
