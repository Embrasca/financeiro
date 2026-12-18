/**
 * GET /api/anexos/:id — download protegido. Confere sessão e permissão (servidor
 * + RLS), registra na auditoria e faz streaming do arquivo vindo do SharePoint.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { baixarArquivo } from "@/integrations/graph/sharepoint.server";
import { pode } from "@/lib/perfis";
import { naoEncontrado, semPermissao } from "@/lib/server/erros";
import { respostaErro, sessaoDaRequisicao } from "@/lib/server/middleware.server";

function disposicao(nome: string): string {
  const ascii = nome.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nome)}`;
}

export const Route = createFileRoute("/api/anexos/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        try {
          const sessao = await sessaoDaRequisicao(request);
          if (!sessao) return Response.json({ erro: "Sessão expirada." }, { status: 401 });
          // Convidado: o banco (RLS) só devolve os documentos que ele pode ver.
          if (
            !sessao.usuario.perfis.includes("externo") &&
            !pode(sessao.usuario.perfis, "anexos.baixar")
          )
            throw semPermissao();
          const id = z.uuid().safeParse(params.id);
          if (!id.success) throw naoEncontrado();

          const anexo = await sessao.banco(async (c) => {
            const { rows } = await c.query<{
              graph_item_id: string;
              nome_armazenado: string;
              mime: string;
              tamanho: string;
            }>(
              "SELECT graph_item_id, nome_armazenado, mime, tamanho FROM anexos WHERE id = $1 AND ativo",
              [id.data],
            );
            if (!rows[0]) return null;
            await c.query(
              `INSERT INTO auditoria (acao, entidade, entidade_id, usuario_id, ip, user_agent)
               VALUES ('download', 'anexos', $1, public.usuario_atual(),
                       nullif(current_setting('app.ip', true), ''),
                       nullif(current_setting('app.user_agent', true), ''))`,
              [id.data],
            );
            return rows[0];
          });
          if (!anexo) throw naoEncontrado();

          const corpo = await baixarArquivo(anexo.graph_item_id);
          return new Response(corpo, {
            status: 200,
            headers: {
              "content-type": anexo.mime,
              "content-length": String(anexo.tamanho),
              "content-disposition": disposicao(anexo.nome_armazenado),
              "cache-control": "private, no-store",
              "x-content-type-options": "nosniff",
            },
          });
        } catch (e) {
          return respostaErro(e);
        }
      },
    },
  },
});
