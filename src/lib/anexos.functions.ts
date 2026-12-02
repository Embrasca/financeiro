import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { ENTIDADES_ANEXO } from "@/lib/perfis";
import { comPerfil } from "@/lib/middleware";

/** Campos seguros: NUNCA inclua o identificador do item ou links do SharePoint aqui (regra Semgrep). */
export interface AnexoResumo {
  id: string;
  nome_armazenado: string;
  nome_original: string;
  tamanho: number;
  mime: string;
  tipo_documento: string;
  criado_em: string;
  enviado_por: string | null;
}

export const listarAnexos = createServerFn({ method: "GET" })
  .middleware([comPerfil("anexos.baixar")])
  .validator((d: unknown) =>
    z.object({ entidade: z.enum(ENTIDADES_ANEXO), entidadeId: z.uuid().optional() }).parse(d),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<AnexoResumo>(
        `SELECT a.id, a.nome_armazenado, a.nome_original, a.tamanho::int AS tamanho, a.mime,
                a.tipo_documento, a.criado_em, u.nome AS enviado_por
         FROM anexos a LEFT JOIN usuarios u ON u.id = a.criado_por
         WHERE a.ativo AND a.entidade = $1 AND ($2::uuid IS NULL OR a.entidade_id = $2)
         ORDER BY a.criado_em DESC LIMIT 100`,
        [data.entidade, data.entidadeId ?? null],
      );
      return rows.map((r) => ({ ...r, criado_em: new Date(r.criado_em).toISOString() }));
    }),
  );
