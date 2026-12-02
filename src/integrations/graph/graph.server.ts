/**
 * Microsoft Graph chamado DIRETAMENTE (sem gateway de terceiros).
 * Token app-only (client credentials) do mesmo registro do Entra ID, com a
 * permissão Sites.Selected concedida apenas ao site "Financeiro".
 * O token fica em cache na memória do isolate até 5 min antes de expirar.
 */
import { exigir } from "@/lib/server/env.server";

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
  const token = await obterToken();
  const r = await fetch(caminho.startsWith("https://") ? caminho : `${GRAPH}${caminho}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
    redirect: init.redirect ?? "follow",
  });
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

export function idDoSite(): string {
  return exigir("GRAPH_SITE_ID");
}
