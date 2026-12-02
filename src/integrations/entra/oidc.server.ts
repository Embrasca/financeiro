/**
 * Login com Microsoft Entra ID — OpenID Connect, authorization code + PKCE.
 *  - fluxo OAuth: `arctic` (provedor MicrosoftEntraId)
 *  - validação do ID token: `jose` com o JWKS do tenant
 *    (assinatura RS256, iss do tenant, aud = client id, exp/nbf, nonce, tid)
 * Nada de criptografia ou validação de token feita à mão.
 */
import { generateCodeVerifier, generateState, MicrosoftEntraId } from "arctic";
import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from "jose";
import { perfisDosGrupos, type Perfil } from "@/lib/perfis";
import { exigir } from "@/lib/server/env.server";
import { hmac, hmacConfere } from "@/lib/server/sessao.server";

export const COOKIE_OIDC = "__Host-oidc";
export const MAX_AGE_OIDC = 600; // 10 min para concluir o login

function cliente() {
  return new MicrosoftEntraId(
    exigir("ENTRA_TENANT_ID"),
    exigir("ENTRA_CLIENT_ID"),
    exigir("ENTRA_CLIENT_SECRET"),
    exigir("ENTRA_REDIRECT_URI"),
  );
}

export interface EstadoOidc {
  state: string;
  verifier: string;
  nonce: string;
}

/** Monta a URL de autorização e o estado a guardar no cookie temporário assinado. */
export async function iniciarLogin(): Promise<{ url: URL; cookie: string }> {
  const estado: EstadoOidc = {
    state: generateState(),
    verifier: generateCodeVerifier(),
    nonce: generateState(),
  };
  const url = cliente().createAuthorizationURL(estado.state, estado.verifier, [
    "openid",
    "profile",
    "email",
  ]);
  url.searchParams.set("nonce", estado.nonce);
  url.searchParams.set("response_mode", "query");
  url.searchParams.set("prompt", "select_account");
  return { url, cookie: await assinarEstado(estado) };
}

async function assinarEstado(e: EstadoOidc): Promise<string> {
  const corpo = btoa(JSON.stringify(e)).replace(/=+$/, "");
  return `${corpo}.${await hmac(`oidc:${corpo}`)}`;
}

export async function lerEstado(cookie: string | undefined): Promise<EstadoOidc | null> {
  if (!cookie) return null;
  const [corpo, assinatura] = cookie.split(".");
  if (!corpo || !assinatura) return null;
  if (!(await hmacConfere(`oidc:${corpo}`, assinatura))) return null;
  try {
    const e = JSON.parse(atob(corpo)) as EstadoOidc;
    return typeof e.state === "string" &&
      typeof e.verifier === "string" &&
      typeof e.nonce === "string"
      ? e
      : null;
  } catch {
    return null;
  }
}

let jwksCache: { tenant: string; jwks: JWTVerifyGetKey } | undefined;
function jwksDoTenant(tenant: string): JWTVerifyGetKey {
  if (jwksCache?.tenant !== tenant) {
    jwksCache = {
      tenant,
      jwks: createRemoteJWKSet(
        new URL(`https://login.microsoftonline.com/${tenant}/discovery/v2.0/keys`),
      ),
    };
  }
  return jwksCache.jwks;
}

export interface IdentidadeEntra {
  oid: string;
  nome: string;
  email: string;
  grupos: string[];
  perfis: Perfil[];
}

export class FalhaLogin extends Error {
  constructor(readonly motivo: string) {
    super(motivo);
  }
}

export interface OpcoesVerificacao {
  tenant: string;
  clientId: string;
  nonce: string;
  jwks: JWTVerifyGetKey;
  grupos: { financeiro?: string; aprovador?: string; contador?: string; ti?: string };
  agora?: Date;
}

/** Valida o ID token e extrai a identidade. Lança FalhaLogin com o motivo (só para log/auditoria). */
export async function verificarIdToken(
  idToken: string,
  o: OpcoesVerificacao,
): Promise<IdentidadeEntra> {
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(idToken, o.jwks, {
      issuer: `https://login.microsoftonline.com/${o.tenant}/v2.0`,
      audience: o.clientId,
      algorithms: ["RS256"],
      clockTolerance: 60,
      requiredClaims: ["exp", "iat", "nonce", "oid", "tid"],
      currentDate: o.agora,
    }));
  } catch (e) {
    throw new FalhaLogin(`token_invalido:${(e as { code?: string }).code ?? "desconhecido"}`);
  }
  if (payload.nonce !== o.nonce) throw new FalhaLogin("nonce_divergente");
  if (payload.tid !== o.tenant) throw new FalhaLogin("tenant_divergente");

  // Segundo fator: exigido por Acesso Condicional (DECISOES D06). Se o token
  // informar os métodos (amr) e não houver MFA, recusa.
  const amr = payload.amr;
  if (Array.isArray(amr) && !amr.includes("mfa")) throw new FalhaLogin("sem_mfa");

  // Excesso de grupos: o app deve emitir só os grupos atribuídos (DECISOES D05).
  if ((payload as { _claim_names?: { groups?: string } })._claim_names?.groups) {
    throw new FalhaLogin("excesso_de_grupos");
  }
  const grupos = Array.isArray(payload.groups)
    ? (payload.groups as unknown[]).filter((g): g is string => typeof g === "string")
    : [];
  const email = String(payload.email ?? payload.preferred_username ?? "").toLowerCase();
  const nome = String(payload.name ?? email ?? "Usuário");

  return {
    oid: String(payload.oid),
    nome: nome.slice(0, 200),
    email: email.slice(0, 320),
    grupos,
    perfis: perfisDosGrupos(grupos, o.grupos),
  };
}

/** Troca o código pelo token e valida a identidade (usado na rota de retorno). */
export async function concluirLogin(code: string, estado: EstadoOidc): Promise<IdentidadeEntra> {
  let idToken: string;
  try {
    const tokens = await cliente().validateAuthorizationCode(code, estado.verifier);
    idToken = tokens.idToken();
  } catch {
    throw new FalhaLogin("troca_de_codigo_falhou");
  }
  const tenant = exigir("ENTRA_TENANT_ID");
  return verificarIdToken(idToken, {
    tenant,
    clientId: exigir("ENTRA_CLIENT_ID"),
    nonce: estado.nonce,
    jwks: jwksDoTenant(tenant),
    grupos: {
      financeiro: process.env.ENTRA_GROUP_FINANCEIRO,
      aprovador: process.env.ENTRA_GROUP_APROVADORES,
      contador: process.env.ENTRA_GROUP_CONTADOR,
      ti: process.env.ENTRA_GROUP_TI,
    },
  });
}

export function urlLogoutMicrosoft(voltarPara: string): string {
  const u = new URL(
    `https://login.microsoftonline.com/${exigir("ENTRA_TENANT_ID")}/oauth2/v2.0/logout`,
  );
  u.searchParams.set("post_logout_redirect_uri", voltarPara);
  return u.toString();
}
