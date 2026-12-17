/**
 * Meu perfil: função, telefone e avatar da própria pessoa (migração 0012).
 * Qualquer pessoa com sessão lê e grava só o seu (também garantido pelo RLS).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigirSessao } from "@/lib/middleware";

export const CORES_AVATAR = [
  "azul",
  "verde",
  "roxo",
  "laranja",
  "rosa",
  "vermelho",
  "cinza",
  "ciano",
] as const;
export type CorAvatar = (typeof CORES_AVATAR)[number];

export interface MeuPerfil {
  funcao: string | null;
  telefone: string | null;
  avatar_cor: CorAvatar | null;
  avatar_foto: string | null;
}

export const meuPerfil = createServerFn({ method: "GET" })
  .middleware([exigirSessao])
  .handler(async ({ context }): Promise<MeuPerfil> => {
    const { rows } = await context.banco((c) =>
      c.query<MeuPerfil>(
        "SELECT funcao, telefone, avatar_cor, avatar_foto FROM public.perfis_usuario WHERE usuario_id = $1",
        [context.usuario.id],
      ),
    );
    return rows[0] ?? { funcao: null, telefone: null, avatar_cor: null, avatar_foto: null };
  });

const vazioParaNulo = (v: string | undefined) => (v && v.trim() ? v.trim() : null);

export const salvarMeuPerfil = createServerFn({ method: "POST" })
  .middleware([exigirSessao])
  .validator(
    z.object({
      funcao: z.string().max(60).optional(),
      telefone: z.string().max(30).optional(),
      avatar_cor: z.enum(CORES_AVATAR).nullable(),
      avatar_foto: z
        .string()
        .max(60000)
        .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/)
        .nullable(),
    }),
  )
  .handler(async ({ context, data }) => {
    const telefone = vazioParaNulo(data.telefone);
    if (telefone && (telefone.length < 8 || !/^[\d\s()+\-.]+$/.test(telefone))) {
      const { ErroApp } = await import("@/lib/server/erros");
      throw new ErroApp("Telefone inválido. Use apenas números, DDD e, se quiser, +55.", 422);
    }
    await context.banco((c) =>
      c.query(
        `INSERT INTO public.perfis_usuario (usuario_id, funcao, telefone, avatar_cor, avatar_foto)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (usuario_id) DO UPDATE
           SET funcao = EXCLUDED.funcao, telefone = EXCLUDED.telefone,
               avatar_cor = EXCLUDED.avatar_cor, avatar_foto = EXCLUDED.avatar_foto`,
        [
          context.usuario.id,
          vazioParaNulo(data.funcao),
          telefone,
          data.avatar_cor,
          data.avatar_foto,
        ],
      ),
    );
    return { ok: true as const };
  });
