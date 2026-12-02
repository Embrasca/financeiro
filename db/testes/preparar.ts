/**
 * Recria um banco de testes limpo, aplica as migrations como app_owner e
 * habilita login dos papéis com senhas locais (só neste banco descartável).
 */
import pg from "pg";
import { migrar } from "../../scripts/migrar";

const BANCO = "financeiro_teste";

export function urls() {
  const admin = process.env.TEST_PG_ADMIN_URL;
  if (!admin)
    throw new Error("Defina TEST_PG_ADMIN_URL (superusuário de um Postgres descartável).");
  const base = new URL(admin);
  const com = (usuario: string, senha: string) => {
    const u = new URL(base);
    u.username = usuario;
    u.password = senha;
    u.pathname = `/${BANCO}`;
    return u.toString();
  };
  return {
    admin,
    dono: com("app_owner", "teste_owner"),
    runtime: com("app_runtime", "local_runtime"),
  };
}

export default async function preparar() {
  const { admin } = urls();
  const c = new pg.Client({ connectionString: admin });
  await c.connect();
  try {
    await c.query(`DROP DATABASE IF EXISTS ${BANCO} WITH (FORCE)`);
    await c.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_owner') THEN
          CREATE ROLE app_owner LOGIN CREATEROLE BYPASSRLS;
        END IF;
      END $$`);
    await c.query("ALTER ROLE app_owner LOGIN PASSWORD 'teste_owner'");
    await c.query(`CREATE DATABASE ${BANCO} OWNER app_owner`);
  } finally {
    await c.end();
  }
  await migrar(urls().dono, { log: false });
  const c2 = new pg.Client({ connectionString: admin });
  await c2.connect();
  try {
    await c2.query("ALTER ROLE app_runtime LOGIN PASSWORD 'local_runtime'");
  } finally {
    await c2.end();
  }
}
