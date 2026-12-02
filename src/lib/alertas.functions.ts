import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigirSessao } from "@/lib/middleware";

export interface AlertaResumo {
  id: string;
  tipo: string;
  severidade: "info" | "atencao" | "critico";
  titulo: string;
  mensagem: string | null;
  criado_em: string;
  visto: boolean;
}

export const contarAlertasNaoVistos = createServerFn({ method: "GET" })
  .middleware([exigirSessao])
  .handler(async ({ context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM alertas a
         WHERE a.criado_em > now() - interval '90 days'
           AND NOT EXISTS (SELECT 1 FROM alertas_vistos v WHERE v.alerta_id = a.id AND v.usuario_id = $1)`,
        [context.usuario.id],
      );
      return { total: rows[0]?.n ?? 0 };
    }),
  );

export const listarAlertas = createServerFn({ method: "GET" })
  .middleware([exigirSessao])
  .validator((d: unknown) =>
    z
      .object({
        limite: z.number().int().min(1).max(200).default(10),
        somenteNaoVistos: z.boolean().default(false),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<AlertaResumo>(
        `SELECT a.id, a.tipo, a.severidade, a.titulo, a.mensagem, a.criado_em,
                EXISTS (SELECT 1 FROM alertas_vistos v WHERE v.alerta_id = a.id AND v.usuario_id = $1) AS visto
         FROM alertas a
         WHERE ($3::boolean = false OR NOT EXISTS (
                 SELECT 1 FROM alertas_vistos v WHERE v.alerta_id = a.id AND v.usuario_id = $1))
         ORDER BY a.criado_em DESC LIMIT $2`,
        [context.usuario.id, data.limite, data.somenteNaoVistos],
      );
      return rows.map((r) => ({ ...r, criado_em: new Date(r.criado_em).toISOString() }));
    }),
  );

export const marcarAlertaVisto = createServerFn({ method: "POST" })
  .middleware([exigirSessao])
  .validator((d: unknown) => z.object({ id: z.uuid() }).parse(d))
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      // RLS: o alerta precisa ser visível ao usuário.
      const { rowCount } = await c.query(
        `INSERT INTO alertas_vistos (alerta_id, usuario_id)
         SELECT a.id, $2 FROM alertas a WHERE a.id = $1
         ON CONFLICT (alerta_id, usuario_id) DO NOTHING`,
        [data.id, context.usuario.id],
      );
      return { ok: true, marcado: (rowCount ?? 0) > 0 };
    }),
  );

export const marcarTodosAlertasVistos = createServerFn({ method: "POST" })
  .middleware([exigirSessao])
  .handler(async ({ context }) =>
    context.banco(async (c) => {
      await c.query(
        `INSERT INTO alertas_vistos (alerta_id, usuario_id)
         SELECT a.id, $1 FROM alertas a
         ON CONFLICT (alerta_id, usuario_id) DO NOTHING`,
        [context.usuario.id],
      );
      return { ok: true };
    }),
  );
