/**
 * Cria (ou reativa) o PRIMEIRO administrador de acessos — quem depois cadastra
 * as demais pessoas na tela Administração › Usuários e perfis.
 *
 * Uso (papel dono do banco, app_owner — nunca o usuário de runtime):
 *   DATABASE_URL_MIGRATIONS=postgres://app_owner:...@host/financeiro \
 *     bun run criar-administrador -- --email voce@embrasca.com.br --nome "Seu Nome" \
 *     [--perfis financeiro,aprovador]
 *
 * O e-mail precisa ser o da conta Microsoft 365 da Embrasca. No primeiro login
 * com essa conta, ela é vinculada a este cadastro.
 */
import { parseArgs } from "node:util";
import pg from "pg";
import { PERFIS } from "../src/lib/perfis";

const { values } = parseArgs({
  options: {
    email: { type: "string" },
    nome: { type: "string" },
    perfis: { type: "string", default: "" },
  },
});

const url = process.env.DATABASE_URL_MIGRATIONS;
const email = values.email?.trim().toLowerCase();
const nome = values.nome?.trim();
const perfis = values
  .perfis!.split(",")
  .map((p) => p.trim().toLowerCase())
  .filter(Boolean);

if (!url || !email || !nome) {
  console.error(
    'Uso: DATABASE_URL_MIGRATIONS=... bun run criar-administrador -- --email x@embrasca.com.br --nome "Nome" [--perfis financeiro,aprovador]',
  );
  process.exit(1);
}
const invalidos = perfis.filter((p) => !(PERFIS as readonly string[]).includes(p));
if (invalidos.length) {
  console.error(`Perfis inválidos: ${invalidos.join(", ")}. Use: ${PERFIS.join(", ")}.`);
  process.exit(1);
}

const c = new pg.Client({ connectionString: url });
await c.connect();
try {
  const { rows } = await c.query<{ id: string }>(
    "SELECT public.usuario_definir_pelo_dono($1, $2, $3::perfil[], true) AS id",
    [email, nome, `{${perfis.join(",")}}`],
  );
  console.log(
    `Administrador pronto: ${nome} <${email}>${perfis.length ? ` · perfis: ${perfis.join(", ")}` : ""} (id ${rows[0]!.id}).`,
  );
  console.log("Entre no sistema com essa conta Microsoft 365 para vincular o acesso.");
} finally {
  await c.end();
}
