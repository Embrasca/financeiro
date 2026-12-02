import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  criarColunasMetadados,
  criarEstruturaDoMes,
  testarAcesso,
} from "@/integrations/graph/sharepoint.server";
import { ErroGraph } from "@/integrations/graph/graph.server";
import { ambiente } from "@/lib/server/env.server";
import { ErroApp } from "@/lib/server/erros";
import { log } from "@/lib/server/log.server";
import { comPerfil, type Banco } from "@/lib/middleware";

/** Status sem segredos: só se cada configuração existe. */
export const statusIntegracoes = createServerFn({ method: "GET" })
  .middleware([comPerfil("admin.ver")])
  .handler(async ({ context }) => {
    const a = ambiente();
    const contagens = await context.banco(async (c) => {
      const { rows } = await c.query<{ pastas: number; anexos: number }>(
        `SELECT (SELECT count(*)::int FROM pastas_sharepoint) AS pastas,
                (SELECT count(*)::int FROM anexos) AS anexos`,
      );
      const exec = await c.query<{
        rotina: string;
        inicio: string;
        fim: string | null;
        status: string;
        mensagem: string | null;
      }>(
        `SELECT DISTINCT ON (rotina) rotina, inicio, fim, status, mensagem
         FROM execucoes_rotina ORDER BY rotina, inicio DESC`,
      );
      return {
        ...rows[0]!,
        execucoes: exec.rows.map((e) => ({
          ...e,
          inicio: new Date(e.inicio).toISOString(),
          fim: e.fim ? new Date(e.fim).toISOString() : null,
        })),
      };
    });
    return {
      ambiente: a.AMBIENTE,
      entra: {
        configurado: !!(
          a.ENTRA_TENANT_ID &&
          a.ENTRA_CLIENT_ID &&
          a.ENTRA_CLIENT_SECRET &&
          a.ENTRA_REDIRECT_URI
        ),
        grupos: [
          a.ENTRA_GROUP_FINANCEIRO,
          a.ENTRA_GROUP_APROVADORES,
          a.ENTRA_GROUP_CONTADOR,
          a.ENTRA_GROUP_TI,
        ].filter(Boolean).length,
      },
      sharepoint: { configurado: !!a.GRAPH_SITE_ID },
      alertas: { teams: !!a.ALERT_TEAMS_WEBHOOK_URL, email: !!a.ALERT_MAIL_FROM },
      ...contagens,
    };
  });

async function registrarExecucao<T>(banco: Banco, fn: () => Promise<T>): Promise<T> {
  const id = await banco(async (c) => {
    const { rows } = await c.query<{ id: string }>(
      "INSERT INTO execucoes_rotina (rotina) VALUES ('teste_integracao') RETURNING id",
    );
    return rows[0]!.id;
  });
  try {
    const r = await fn();
    await banco((c) =>
      c.query("UPDATE execucoes_rotina SET status = 'sucesso', fim = now() WHERE id = $1", [id]),
    );
    return r;
  } catch (e) {
    const msg =
      e instanceof ErroGraph ? `Graph respondeu ${e.status} (${e.codigo})` : "Falha inesperada";
    await banco((c) =>
      c.query(
        "UPDATE execucoes_rotina SET status = 'falha', fim = now(), mensagem = $2 WHERE id = $1",
        [id, msg],
      ),
    );
    log("erro", "teste_integracao_falhou", { erro: e });
    throw new ErroApp(`Não foi possível acessar o SharePoint: ${msg}.`, 502);
  }
}

export const testarSharepoint = createServerFn({ method: "POST" })
  .middleware([comPerfil("admin.editar")])
  .handler(async ({ context }) => registrarExecucao(context.banco, () => testarAcesso()));

/** Cria a estrutura de um mês (chamado mês a mês pela tela, para respeitar o limite de subrequisições). */
export const criarEstruturaMes = createServerFn({ method: "POST" })
  .middleware([comPerfil("admin.editar")])
  .validator((d: unknown) =>
    z
      .object({ ano: z.number().int().min(2024).max(2100), mes: z.number().int().min(1).max(12) })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    registrarExecucao(context.banco, () =>
      context.banco((c) => criarEstruturaDoMes(c, data.ano, data.mes)),
    ),
  );

export const criarColunas = createServerFn({ method: "POST" })
  .middleware([comPerfil("admin.editar")])
  .handler(async ({ context }) => registrarExecucao(context.banco, () => criarColunasMetadados()));
