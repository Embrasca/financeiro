/**
 * LOGIN_DE_TESTE_DESENVOLVIMENTO — este marcador NÃO pode aparecer no build
 * publicado (o CI procura por ele em dist/). Só é importado dinamicamente
 * atrás de `import.meta.env.DEV` e com APP_ENV=development + DEV_LOGIN=true.
 */
import { semSessao } from "@/integrations/db/banco.server";
import { PERFIS, type Perfil } from "@/lib/perfis";
import { devLoginHabilitado } from "./env.server";
import { criarSessao, registrarAcesso } from "./sessao.server";

export const MARCADOR = "LOGIN_DE_TESTE_DESENVOLVIMENTO";

export async function loginDeTeste(
  perfis: string[],
  ip: string | null,
  ua: string | null,
): Promise<string> {
  if (!devLoginHabilitado()) throw new Error("Login de teste desabilitado.");
  const validos = perfis.filter((p): p is Perfil => (PERFIS as readonly string[]).includes(p));
  if (validos.length === 0) throw new Error("Escolha ao menos um perfil.");
  const apelido = validos.join("-");
  const { rows } = await semSessao((c) =>
    c.query<{ id: string }>("SELECT public.usuario_sincronizar($1, $2, $3, $4::perfil[]) AS id", [
      `dev-${apelido}`,
      `Teste ${validos.map((p) => p[0]!.toUpperCase() + p.slice(1)).join(" + ")}`,
      `${apelido}@dev.local`,
      `{${validos.join(",")}}`,
    ]),
  );
  const usuarioId = rows[0]!.id;
  const id = await criarSessao(usuarioId, ip, ua);
  await registrarAcesso("login", usuarioId, { metodo: "dev", marcador: MARCADOR }, ip, ua);
  return id;
}
