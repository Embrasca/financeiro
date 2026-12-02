/**
 * Sessão própria (docs/DECISOES.md D07):
 *  - cookie __Host-sessao: ID aleatório de 256 bits (HttpOnly, Secure, SameSite=Lax, Path=/)
 *  - banco: só o HMAC-SHA256(SESSION_SECRET, ID)
 *  - 30 min sem uso / 10 h no máximo — validados no banco (sessao_validar)
 */
import { semSessao } from "@/integrations/db/banco.server";
import { exigir } from "./env.server";

export const COOKIE_SESSAO = "__Host-sessao";
export const MAX_AGE_SESSAO = 10 * 60 * 60; // 10 h

export interface UsuarioSessao {
  id: string;
  nome: string;
  email: string;
  perfis: string[];
  expiraEm: string;
}

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) =>
  [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function novoIdAleatorio(bytes = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

let chaveCache: { segredo: string; chave: CryptoKey } | undefined;
async function chaveHmac(): Promise<CryptoKey> {
  const segredo = exigir("SESSION_SECRET");
  if (segredo.length < 32) throw new Error("SESSION_SECRET precisa ter pelo menos 32 caracteres.");
  if (chaveCache?.segredo === segredo) return chaveCache.chave;
  const chave = await crypto.subtle.importKey(
    "raw",
    enc.encode(segredo),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
  chaveCache = { segredo, chave };
  return chave;
}

export async function hmac(valor: string): Promise<string> {
  return hex(await crypto.subtle.sign("HMAC", await chaveHmac(), enc.encode(valor)));
}

/** Confere uma assinatura HMAC (hex) em tempo constante, via WebCrypto. */
export async function hmacConfere(valor: string, assinaturaHex: string): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/.test(assinaturaHex)) return false;
  const bytes = new Uint8Array(assinaturaHex.match(/../g)!.map((h) => parseInt(h, 16)));
  return crypto.subtle.verify("HMAC", await chaveHmac(), bytes, enc.encode(valor));
}

/** Formato do ID do cookie: 43 caracteres base64url. Rejeita lixo antes de ir ao banco. */
export function idSessaoValido(id: string | undefined): id is string {
  return !!id && /^[A-Za-z0-9_-]{43}$/.test(id);
}

export async function criarSessao(usuarioId: string, ip: string | null, ua: string | null) {
  const id = novoIdAleatorio();
  const hash = await hmac(id);
  await semSessao(
    (c) => c.query("SELECT public.sessao_criar($1, $2, $3, $4)", [usuarioId, hash, ip, ua]),
    {
      ip,
      userAgent: ua,
    },
  );
  return id;
}

export async function validarSessao(
  id: string | undefined,
): Promise<{ usuario: UsuarioSessao; hash: string } | null> {
  if (!idSessaoValido(id)) return null;
  const hash = await hmac(id);
  const { rows } = await semSessao((c) =>
    c.query<{
      usuario_id: string;
      nome: string;
      email: string;
      perfis: string[];
      expira_absoluta_em: string | Date;
    }>("SELECT * FROM public.sessao_validar($1)", [hash]),
  );
  const r = rows[0];
  if (!r) return null;
  return {
    hash,
    usuario: {
      id: r.usuario_id,
      nome: r.nome,
      email: r.email,
      perfis: r.perfis,
      expiraEm: new Date(r.expira_absoluta_em).toISOString(),
    },
  };
}

export async function encerrarSessao(id: string | undefined, motivo: string) {
  if (!idSessaoValido(id)) return null;
  const hash = await hmac(id);
  const { rows } = await semSessao((c) =>
    c.query<{ usuario_id: string | null }>("SELECT public.sessao_encerrar($1, $2) AS usuario_id", [
      hash,
      motivo,
    ]),
  );
  return rows[0]?.usuario_id ?? null;
}

export function opcoesCookieSessao() {
  return {
    httpOnly: true,
    secure: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: MAX_AGE_SESSAO,
  };
}

export async function registrarAcesso(
  acao: "login" | "login_falha" | "logout" | "sessao_expirada" | "acesso_negado",
  usuarioId: string | null,
  detalhes: Record<string, unknown>,
  ip: string | null,
  ua: string | null,
) {
  await semSessao((c) =>
    c.query("SELECT public.registrar_acesso($1, $2, $3::jsonb, $4, $5)", [
      acao,
      usuarioId,
      JSON.stringify(detalhes),
      ip,
      ua,
    ]),
  );
}
