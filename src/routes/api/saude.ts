/**
 * GET /api/saude — para o monitor externo de disponibilidade.
 * Verifica banco e Graph; responde só {status} (sem detalhes).
 */
import { createFileRoute } from "@tanstack/react-router";
import { semSessao } from "@/integrations/db/banco.server";
import { testarAcesso } from "@/integrations/graph/sharepoint.server";
import { log } from "@/lib/server/log.server";

const comPrazo = <T>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("prazo")), ms))]);

let cache: { em: number; ok: boolean } | undefined;

export const Route = createFileRoute("/api/saude")({
  server: {
    handlers: {
      GET: async () => {
        if (!cache || Date.now() - cache.em > 30_000) {
          const [banco, graph] = await Promise.allSettled([
            comPrazo(
              semSessao((c) => c.query("SELECT 1")),
              5000,
            ),
            comPrazo(testarAcesso(), 5000),
          ]);
          const ok = banco.status === "fulfilled" && graph.status === "fulfilled";
          if (!ok) log("aviso", "saude_degradada", { banco: banco.status, graph: graph.status });
          cache = { em: Date.now(), ok };
        }
        return Response.json(
          { status: cache.ok ? "ok" : "indisponivel" },
          { status: cache.ok ? 200 : 503, headers: { "cache-control": "no-store" } },
        );
      },
    },
  },
});
