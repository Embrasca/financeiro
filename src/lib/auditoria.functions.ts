import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { comPerfil } from "@/lib/middleware";
import { consultarAuditoria } from "@/lib/server/auditoria.server";

/** Tabelas auditadas que aparecem no filtro (os logins têm tela própria, em Acessos). */
export const ENTIDADES_AUDITADAS = {
  titulos: "Contas a pagar e a receber",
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
      const rows = await consultarAuditoria(c, data);
      // Alterações que só mexeram em carimbos (ex.: último uso) não interessam aqui.
      return rows
        .filter((r) => r.acao !== "alteracao" || r.mudancas.length > 0)
        .map((r) => ({ ...r, criado_em: new Date(r.criado_em).toISOString() }));
    }),
  );
