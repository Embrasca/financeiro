/**
 * Administração › Regras e limites. Ler: TI e aprovador. Alterar: só a TI
 * (também garantido pela política RLS de `configuracoes`). Cada alteração de
 * regra de aprovação gera alerta crítico (trigger) e fica na auditoria.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { comPerfil } from "@/lib/middleware";
import { CHAVES_REGRAS, definicao, deTela, paraTela, REGRAS } from "@/lib/regras";
import { ErroApp, semPermissao } from "@/lib/server/erros";

export interface RegraAtual {
  chave: string;
  valor: string;
  alterado_em: string | null;
  alterado_por: string | null;
}

export const listarRegras = createServerFn({ method: "GET" })
  .middleware([comPerfil("admin.limites.ver")])
  .handler(async ({ context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<{
        chave: string;
        valor: unknown;
        atualizado_em: Date;
        criado_em: Date;
        alterado_por: string | null;
      }>(
        `SELECT cfg.chave, cfg.valor, cfg.atualizado_em, cfg.criado_em, u.nome AS alterado_por
         FROM configuracoes cfg LEFT JOIN usuarios u ON u.id = cfg.atualizado_por
         WHERE cfg.chave = ANY ($1::text[])`,
        [CHAVES_REGRAS],
      );
      const porChave = new Map(rows.map((r) => [r.chave, r]));
      return REGRAS.map((d): RegraAtual => {
        const r = porChave.get(d.chave);
        const alterada = r && r.atualizado_em.getTime() - r.criado_em.getTime() > 1000;
        return {
          chave: d.chave,
          valor: r ? paraTela(d.tipo, r.valor) : "",
          alterado_em: alterada ? r.atualizado_em.toISOString() : null,
          alterado_por: alterada ? r.alterado_por : null,
        };
      });
    }),
  );

export const alterarRegra = createServerFn({ method: "POST" })
  .middleware([comPerfil("admin.editar")])
  .validator((d: unknown) => {
    const v = z
      .object({ chave: z.enum(CHAVES_REGRAS), valor: z.string().trim().min(1).max(40) })
      .parse(d);
    try {
      return { chave: v.chave, json: JSON.stringify(deTela(definicao(v.chave).tipo, v.valor)) };
    } catch (e) {
      throw new ErroApp((e as Error).message, 422);
    }
  })
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      const r = await c.query(
        "UPDATE configuracoes SET valor = $2::jsonb WHERE chave = $1 AND valor IS DISTINCT FROM $2::jsonb",
        [data.chave, data.json],
      );
      if (r.rowCount === 0) {
        const { rowCount } = await c.query("SELECT 1 FROM configuracoes WHERE chave = $1", [
          data.chave,
        ]);
        if (!rowCount) throw semPermissao();
      }
      return { ok: true, alterada: (r.rowCount ?? 0) > 0 };
    }),
  );
