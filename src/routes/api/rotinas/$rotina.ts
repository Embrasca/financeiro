/**
 * GET /api/rotinas/<rotina> — chamado pelo Vercel Cron (horários em vite.config.ts).
 * Só aceita quem mandar `Authorization: Bearer <CRON_SECRET>` (a Vercel envia
 * automaticamente quando a variável CRON_SECRET existe no projeto).
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import { ambiente } from "@/lib/server/env.server";
import { log } from "@/lib/server/log.server";

const resumo = (v: string) => createHash("sha256").update(v).digest();

function autorizado(request: Request): boolean {
  const segredo = ambiente().CRON_SECRET;
  if (!segredo || segredo.length < 32) return false;
  const recebido = request.headers.get("authorization") ?? "";
  return timingSafeEqual(resumo(recebido), resumo(`Bearer ${segredo}`));
}

export const Route = createFileRoute("/api/rotinas/$rotina")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        if (!autorizado(request)) return new Response("Não autorizado", { status: 401 });
        const { ROTINAS, executarRotinaAgendada } = await import("@/rotinas/agendador.server");
        const rotina = ROTINAS.find((r) => r === params.rotina);
        if (!rotina) return new Response("Não encontrado", { status: 404 });
        try {
          await executarRotinaAgendada(rotina);
          return Response.json({ ok: true });
        } catch (erro) {
          log("erro", "rotina_falhou", { rotina, erro });
          return Response.json({ ok: false }, { status: 500 });
        }
      },
    },
  },
});
