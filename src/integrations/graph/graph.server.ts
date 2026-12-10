/**
 * Microsoft Graph chamado DIRETAMENTE (sem gateway de terceiros).
 * Token app-only (client credentials) do mesmo registro do Entra ID, com
 * permissão de aplicativo no SharePoint (Sites.ReadWrite.All ou Sites.Selected).
 * O token fica em cache na memória até 5 min antes de expirar; em 401/403 o
 * cache é descartado e a chamada é repetida uma vez com um token novo.
 */
import { ambiente, exigir } from "@/lib/server/env.server";

const GRAPH = "https://graph.microsoft.com/v1.0";

let tokenCache: { token: string; expiraEm: number } | undefined;

export class ErroGraph extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
  ) {
    super(`Graph ${status} ${codigo}`);
  }
}

async function obterToken(): Promise<string> {
  if (tokenCache && tokenCache.expiraEm > Date.now() + 5 * 60_000) return tokenCache.token;
  const tenant = exigir("ENTRA_TENANT_ID");
  const corpo = new URLSearchParams({
    client_id: exigir("ENTRA_CLIENT_ID"),
    client_secret: exigir("ENTRA_CLIENT_SECRET"),
    scope: "https://graph.microsoft.com/.default",
    grant_type: "client_credentials",
  });
  const r = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: corpo,
  });
  if (!r.ok) throw new ErroGraph(r.status, "token");
  const j = (await r.json()) as { access_token: string; expires_in: number };
  tokenCache = { token: j.access_token, expiraEm: Date.now() + j.expires_in * 1000 };
  return j.access_token;
}

/** Chamada autenticada ao Graph. `caminho` começa com "/". */
export async function graph(caminho: string, init: RequestInit = {}): Promise<Response> {
  const url = caminho.startsWith("https://") ? caminho : `${GRAPH}${caminho}`;
  const chamar = async () =>
    fetch(url, {
      ...init,
      headers: { authorization: `Bearer ${await obterToken()}`, ...(init.headers ?? {}) },
      redirect: init.redirect ?? "follow",
    });
  let r = await chamar();
  // Permissão concedida depois que o token foi emitido: o token em cache não a
  // inclui. Descarta o cache e tenta uma única vez com um token novo.
  if ((r.status === 401 || r.status === 403) && !(init.body instanceof ReadableStream)) {
    tokenCache = undefined;
    r = await chamar();
  }
  if (!r.ok && r.status !== 302) {
    let codigo = "erro";
    try {
      codigo = ((await r.clone().json()) as { error?: { code?: string } }).error?.code ?? codigo;
    } catch {
      /* corpo não-JSON */
    }
    throw new ErroGraph(r.status, codigo);
  }
  return r;
}

export async function graphJson<T>(caminho: string, init: RequestInit = {}): Promise<T> {
  return (await (await graph(caminho, init)).json()) as T;
}

/**
 * Site FINANCEIRO (https://embrascabr.sharepoint.com/sites/FINANCEIRO).
 * Identificador público do site (não é segredo); GRAPH_SITE_ID substitui se definido.
 */
export const SITE_FINANCEIRO =
  "embrascabr.sharepoint.com,974e8c0b-7c42-4b4b-8f14-b3fa756c7dc9,7368c800-10c3-4ab3-a822-deb727b12f89";

export function idDoSite(): string {
  return ambiente().GRAPH_SITE_ID ?? SITE_FINANCEIRO;
}
