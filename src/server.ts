/**
 * Entrada do Worker: cabeçalhos de segurança, nonce da CSP por requisição,
 * página de erro com a marca e rotinas agendadas (Cron Triggers).
 */
import "./lib/error-capture";

import { AsyncLocalStorage } from "node:async_hooks";
import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { log } from "./lib/server/log.server";
import { aplicarCabecalhos } from "./lib/server/seguranca.server";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

// O router lê o nonce desta requisição (src/router.tsx).
const nonces = new AsyncLocalStorage<string>();
(globalThis as { __nonceCsp?: () => string | undefined }).__nonceCsp = () => nonces.getStore();

let serverEntryPromise: Promise<ServerEntry> | undefined;
function getServerEntry(): Promise<ServerEntry> {
  serverEntryPromise ??= import("@tanstack/react-start/server-entry").then(
    (m) => (m as { default?: ServerEntry }).default ?? (m as unknown as ServerEntry),
  );
  return serverEntryPromise;
}

function paginaDeErro(): Response {
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function ehErroSsrEngolido(body: string, status: number): boolean {
  try {
    const p = JSON.parse(body) as Record<string, unknown>;
    if (!p || Array.isArray(p) || typeof p !== "object") return false;
    const chaves = new Set(["message", "status", "unhandled"]);
    return (
      Object.keys(p).every((k) => chaves.has(k)) &&
      p.unhandled === true &&
      p.message === "HTTPError" &&
      (p.status === undefined || p.status === status)
    );
  } catch {
    return false;
  }
}

// O h3 transforma exceções em uma resposta 500 JSON genérica; trocamos pela página com a marca.
async function normalizarErroSsr(r: Response): Promise<Response> {
  if (r.status < 500 || !(r.headers.get("content-type") ?? "").includes("application/json"))
    return r;
  const body = await r.clone().text();
  if (!ehErroSsrEngolido(body, r.status)) return r;
  log("erro", "ssr_falhou", {
    erro: consumeLastCapturedError() ?? new Error("erro de SSR engolido"),
  });
  return paginaDeErro();
}

function novoNonce(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...b));
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const nonce = novoNonce();
    const dev = env.APP_ENV === "development";
    return nonces.run(nonce, async () => {
      let resposta: Response;
      try {
        const handler = await getServerEntry();
        resposta = await normalizarErroSsr(await handler.fetch(request, env, ctx));
      } catch (erro) {
        log("erro", "requisicao_falhou", { erro });
        resposta = paginaDeErro();
      }
      return aplicarCabecalhos(resposta, nonce, dev);
    });
  },

  async scheduled(controller: ScheduledController, _env: Env, ctx: ExecutionContext) {
    const { executarRotinaAgendada } = await import("./rotinas/agendador.server");
    ctx.waitUntil(executarRotinaAgendada(controller.cron));
  },
};
