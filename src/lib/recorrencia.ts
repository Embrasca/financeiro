import type { Consulta } from "@/integrations/db/banco.server";
import { pode } from "@/lib/perfis";

/**
 * Cria as contas dos modelos recorrentes do mês atual e do próximo (se faltarem).
 * Segura para chamar sempre: o banco não duplica. Só quem pode editar contas gera.
 */
export async function gerarRecorrentesPendentes(c: Consulta, perfis: string[]): Promise<number> {
  if (!pode(perfis, "titulos.editar")) return 0;
  const r = await c.query<{ n: number }>(
    `SELECT public.recorrencia_gerar(
       (date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo') + interval '1 month')::date) AS n`,
  );
  return r.rows[0]?.n ?? 0;
}
