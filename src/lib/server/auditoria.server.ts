/**
 * Consulta da trilha de auditoria (só servidor). Fica fora do *.functions.ts
 * porque a lista de campos ocultos cita identificadores que nunca podem ser
 * lidos por código que responde ao navegador (regra Semgrep item-id-do-sharepoint-exposto).
 */
import type { Consulta } from "@/integrations/db/banco.server";
import type { EntidadeAuditada, EventoAuditoria } from "@/lib/auditoria.functions";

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

export interface FiltrosAuditoria {
  dias: number;
  entidade?: EntidadeAuditada;
  entidadeId?: string;
  busca?: string;
}

export async function consultarAuditoria(c: Consulta, f: FiltrosAuditoria) {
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
    [f.dias, f.entidade ?? null, f.entidadeId ?? null, f.busca || null, OCULTOS],
  );
  return rows;
}
