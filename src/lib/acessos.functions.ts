import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { comPerfil } from "@/lib/middleware";

export interface EventoAcesso {
  id: string;
  acao: "login" | "login_falha" | "logout" | "sessao_expirada" | "acesso_negado";
  motivo: string | null;
  perfis: string[] | null;
  usuario: string | null;
  email: string | null;
  ip: string | null;
  navegador: string | null;
  criado_em: string;
}

/** Tentativas de login, saídas e recusas (para diagnosticar problemas de acesso). */
export const listarAcessos = createServerFn({ method: "GET" })
  .middleware([comPerfil("auditoria.ver")])
  .validator((d: unknown) =>
    z
      .object({
        dias: z.number().int().min(1).max(90).default(7),
        somenteFalhas: z.boolean().default(false),
        busca: z.string().trim().max(120).optional(),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<EventoAcesso>(
        `SELECT a.id, a.acao, a.detalhes->>'motivo' AS motivo,
                CASE WHEN jsonb_typeof(a.detalhes->'perfis') = 'array'
                     THEN ARRAY(SELECT jsonb_array_elements_text(a.detalhes->'perfis')) END AS perfis,
                coalesce(u.nome, a.detalhes->>'nome') AS usuario,
                coalesce(u.email, a.detalhes->>'email') AS email, a.ip, left(a.user_agent, 160) AS navegador, a.criado_em
         FROM auditoria a LEFT JOIN usuarios u ON u.id = a.usuario_id
         WHERE a.entidade = 'acesso'
           AND a.criado_em > now() - make_interval(days => $1)
           AND ($2::boolean = false OR a.acao IN ('login_falha', 'acesso_negado'))
           AND ($3::text IS NULL
                OR coalesce(u.nome, a.detalhes->>'nome') ILIKE '%' || $3 || '%'
                OR coalesce(u.email, a.detalhes->>'email') ILIKE '%' || $3 || '%'
                OR a.ip = $3)
         ORDER BY a.criado_em DESC
         LIMIT 500`,
        [data.dias, data.somenteFalhas, data.busca || null],
      );
      return rows.map((r) => ({ ...r, criado_em: new Date(r.criado_em).toISOString() }));
    }),
  );
