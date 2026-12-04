/**
 * Cadastro de quem pode entrar no sistema (DECISOES D36). Só o administrador
 * de acessos. A regra também está no banco: as funções usuario_cadastrar,
 * usuario_alterar e usuario_desvincular recusam quem não é administrador.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { comPerfil } from "@/lib/middleware";
import { PERFIS } from "@/lib/perfis";

export interface UsuarioCadastrado {
  id: string;
  nome: string;
  email: string;
  perfis: string[];
  administrador: boolean;
  ativo: boolean;
  vinculado: boolean;
  vinculado_em: string | null;
  ultimo_login_em: string | null;
  criado_em: string;
}

const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);

export const listarUsuarios = createServerFn({ method: "GET" })
  .middleware([comPerfil("usuarios.gerenciar")])
  .handler(async ({ context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<
        Omit<UsuarioCadastrado, "vinculado_em" | "ultimo_login_em" | "criado_em"> & {
          vinculado_em: Date | null;
          ultimo_login_em: Date | null;
          criado_em: Date;
        }
      >(
        `SELECT id, nome, email, perfis::text[] AS perfis, administrador, ativo,
                oid_entra IS NOT NULL AS vinculado, vinculado_em, ultimo_login_em, criado_em
         FROM usuarios
         WHERE oid_entra IS DISTINCT FROM 'sistema'
         ORDER BY ativo DESC, nome`,
      );
      return rows.map((r): UsuarioCadastrado => ({
        ...r,
        vinculado_em: iso(r.vinculado_em),
        ultimo_login_em: iso(r.ultimo_login_em),
        criado_em: iso(r.criado_em)!,
      }));
    }),
  );

const campos = z.object({
  nome: z.string().trim().min(2, "Informe o nome.").max(200),
  email: z.string().trim().toLowerCase().email("E-mail inválido.").max(320),
  perfis: z.array(z.enum(PERFIS)).max(PERFIS.length),
  administrador: z.boolean(),
});

const perfisSql = (p: readonly string[]) => `{${[...new Set(p)].join(",")}}`;

export const cadastrarUsuario = createServerFn({ method: "POST" })
  .middleware([comPerfil("usuarios.gerenciar")])
  .validator((d: unknown) => campos.parse(d))
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<{ id: string }>(
        "SELECT public.usuario_cadastrar($1, $2, $3::perfil[], $4) AS id",
        [data.email, data.nome, perfisSql(data.perfis), data.administrador],
      );
      return { id: rows[0]!.id };
    }),
  );

export const alterarUsuario = createServerFn({ method: "POST" })
  .middleware([comPerfil("usuarios.gerenciar")])
  .validator((d: unknown) => campos.extend({ id: z.string().uuid(), ativo: z.boolean() }).parse(d))
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      await c.query("SELECT public.usuario_alterar($1, $2, $3, $4::perfil[], $5, $6)", [
        data.id,
        data.email,
        data.nome,
        perfisSql(data.perfis),
        data.administrador,
        data.ativo,
      ]);
      return { ok: true };
    }),
  );

export const desvincularUsuario = createServerFn({ method: "POST" })
  .middleware([comPerfil("usuarios.gerenciar")])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      await c.query("SELECT public.usuario_desvincular($1)", [data.id]);
      return { ok: true };
    }),
  );
