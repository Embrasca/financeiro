import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { comPerfil } from "@/lib/middleware";

/** Tabelas auditadas que aparecem no filtro (os logins têm tela própria, em Acessos). */
export const ENTIDADES_AUDITADAS = {
  lancamentos: "Lançamentos",
  partidas: "Partidas",
  periodos: "Períodos",
  periodos_reaberturas: "Reaberturas de período",
  contas_contabeis: "Plano de contas",
  categorias: "Categorias",
  centros_custo: "Centros de custo",
  parceiros: "Parceiros",
  parceiros_historico_bancario: "Dados bancários (histórico)",
  contas_bancarias: "Contas bancárias",
  configuracoes: "Configurações e limites",
  tipos_retencao: "Retenções",
  anexos: "Anexos",
  usuarios: "Usuários e perfis",
} as const;
export type EntidadeAuditada = keyof typeof ENTIDADES_AUDITADAS;

export interface Mudanca {
  campo: string;
  antes: string | null;
  depois: string | null;
}

export interface EventoAuditoria {
  id: string;
  acao: string;
  entidade: string;
  entidade_id: string | null;
  usuario: string | null;
  email: string | null;
  ip: string | null;
  criado_em: string;
  mudancas: Mudanca[];
}

// Campos que nunca vão ao navegador (item id do Graph, identificador da conta
// Microsoft) e carimbos que mudam em toda alteração.
const OCULTOS = [
  "graph_item_id",
  "oid_entra",
  "transacao_criacao",
  "criado_em",
  "criado_por",
  "atualizado_em",
  "atualizado_por",
];

/** Trilha de auditoria: inclusões e alterações, com o que mudou (antes → depois). */
export const listarAuditoria = createServerFn({ method: "GET" })
  .middleware([comPerfil("auditoria.ver")])
  .validator((d: unknown) =>
    z
      .object({
        dias: z.number().int().min(1).max(365).default(7),
        entidade: z
          .enum(Object.keys(ENTIDADES_AUDITADAS) as [EntidadeAuditada, ...EntidadeAuditada[]])
          .optional(),
        entidadeId: z.string().uuid().optional(),
        busca: z.string().trim().max(120).optional(),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<EventoAuditoria>(
        `SELECT a.id, a.acao, a.entidade, a.entidade_id,
                u.nome AS usuario, u.email, a.ip, a.criado_em,
                coalesce((
                  SELECT jsonb_agg(jsonb_build_object('campo', k, 'antes', a.antes ->> k, 'depois', a.depois ->> k)
                                   ORDER BY k)
                  FROM jsonb_object_keys(coalesce(a.depois, a.antes)) AS k
                  WHERE NOT (k = ANY ($5::text[]))
                    AND (a.antes IS NULL OR (a.antes -> k) IS DISTINCT FROM (a.depois -> k))
                    AND (a.antes IS NOT NULL OR jsonb_typeof(a.depois -> k) <> 'null')
                ), '[]'::jsonb) AS mudancas
         FROM auditoria a LEFT JOIN usuarios u ON u.id = a.usuario_id
         WHERE a.entidade <> 'acesso'
           AND a.criado_em > now() - make_interval(days => $1)
           AND ($2::text IS NULL OR a.entidade = $2)
           AND ($3::uuid IS NULL OR a.entidade_id = $3)
           AND ($4::text IS NULL OR u.nome ILIKE '%' || $4 || '%' OR u.email ILIKE '%' || $4 || '%'
                OR a.ip = $4)
         ORDER BY a.criado_em DESC
         LIMIT 300`,
        [data.dias, data.entidade ?? null, data.entidadeId ?? null, data.busca || null, OCULTOS],
      );
      // Alterações que só mexeram em carimbos (ex.: último uso) não interessam aqui.
      return rows
        .filter((r) => r.acao !== "alteracao" || r.mudancas.length > 0)
        .map((r) => ({ ...r, criado_em: new Date(r.criado_em).toISOString() }));
    }),
  );
