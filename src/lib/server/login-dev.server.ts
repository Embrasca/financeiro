/**
 * LOGIN_DE_TESTE_DESENVOLVIMENTO — este marcador NÃO pode aparecer no build
 * publicado (o CI procura por ele em dist/). Só é importado dinamicamente
 * atrás de `import.meta.env.DEV` e com APP_ENV=development + DEV_LOGIN=true.
 *
 * Cria o cadastro com o papel dono (DATABASE_URL_MIGRATIONS, só local) e depois
 * passa pelo mesmo caminho do login real (usuario_entrar → sessao_criar).
 */
import { semSessao } from "@/integrations/db/banco.server";
import { ADMINISTRADOR, PERFIS, type Perfil } from "@/lib/perfis";
import { devLoginHabilitado } from "./env.server";
import { criarSessao, registrarAcesso } from "./sessao.server";

export const MARCADOR = "LOGIN_DE_TESTE_DESENVOLVIMENTO";

export async function loginDeTeste(
  papeis: string[],
  ip: string | null,
  ua: string | null,
): Promise<string> {
  if (!devLoginHabilitado()) throw new Error("Login de teste desabilitado.");
  const perfis = papeis.filter((p): p is Perfil => (PERFIS as readonly string[]).includes(p));
  const administrador = papeis.includes(ADMINISTRADOR);
  if (perfis.length === 0 && !administrador) throw new Error("Escolha ao menos um perfil.");
  const urlDono = process.env.DATABASE_URL_MIGRATIONS;
  if (!urlDono) throw new Error("Login de teste precisa de DATABASE_URL_MIGRATIONS no .env.local.");

  const apelido = [...perfis, ...(administrador ? ["admin"] : [])].join("-");
  const email = `${apelido}@dev.local`;
  const nome = `Teste ${apelido}`;
  const { default: pg } = await import("pg");
  const dono = new pg.Client({ connectionString: urlDono });
  await dono.connect();
  try {
    await dono.query("SELECT public.usuario_definir_pelo_dono($1, $2, $3::perfil[], $4)", [
      email,
      nome,
      `{${perfis.join(",")}}`,
      administrador,
    ]);
  } finally {
    await dono.end();
  }

  const { rows } = await semSessao((c) =>
    c.query<{ usuario_id: string | null; situacao: string }>(
      "SELECT usuario_id, situacao FROM public.usuario_entrar($1, $2)",
      [`dev-${apelido}`, email],
    ),
  );
  const r = rows[0];
  if (!r?.usuario_id || r.situacao !== "ok") throw new Error(`Login de teste: ${r?.situacao}`);
  const id = await criarSessao(r.usuario_id, ip, ua);
  await registrarAcesso("login", r.usuario_id, { metodo: "dev", marcador: MARCADOR }, ip, ua);
  return id;
}
