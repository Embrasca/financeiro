/**
 * Aplica as migrations de db/migrations em ordem, cada uma numa transação.
 * Uso: DATABASE_URL_MIGRATIONS=postgres://... bun scripts/migrar.ts [--status]
 *
 * - Usa o papel dono (app_owner). Nunca rode com o usuário de runtime.
 * - Tabela _migracoes guarda nome + SHA-256; alterar uma migration já
 *   aplicada é erro (crie uma nova).
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

const PASTA = join(import.meta.dirname, "..", "db", "migrations");

export async function migrar(url: string, opcoes: { somenteStatus?: boolean; log?: boolean } = {}) {
  const log = opcoes.log === false ? () => {} : console.log;
  const cliente = new pg.Client({ connectionString: url });
  await cliente.connect();
  try {
    await cliente.query(`
      CREATE TABLE IF NOT EXISTS public._migracoes (
        nome text PRIMARY KEY,
        sha256 text NOT NULL,
        aplicada_em timestamptz NOT NULL DEFAULT now()
      )`);
    await cliente.query("REVOKE ALL ON public._migracoes FROM PUBLIC");

    const aplicadas = new Map(
      (
        await cliente.query<{ nome: string; sha256: string }>(
          "SELECT nome, sha256 FROM public._migracoes",
        )
      ).rows.map((r) => [r.nome, r.sha256]),
    );
    const arquivos = readdirSync(PASTA)
      .filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f))
      .sort();

    for (const arquivo of arquivos) {
      const sql = readFileSync(join(PASTA, arquivo), "utf8");
      const hash = createHash("sha256").update(sql).digest("hex");
      const anterior = aplicadas.get(arquivo);
      if (anterior) {
        if (anterior !== hash) {
          throw new Error(
            `Migration ${arquivo} foi alterada depois de aplicada. Crie uma nova migration.`,
          );
        }
        continue;
      }
      if (opcoes.somenteStatus) {
        log(`pendente: ${arquivo}`);
        continue;
      }
      log(`aplicando: ${arquivo}`);
      await cliente.query("BEGIN");
      try {
        await cliente.query(sql);
        await cliente.query("INSERT INTO public._migracoes (nome, sha256) VALUES ($1, $2)", [
          arquivo,
          hash,
        ]);
        await cliente.query("COMMIT");
      } catch (erro) {
        await cliente.query("ROLLBACK");
        throw new Error(`Falha em ${arquivo}: ${(erro as Error).message}`, { cause: erro });
      }
    }
    log("migrations em dia.");
  } finally {
    await cliente.end();
  }
}

if (import.meta.main) {
  const url = process.env.DATABASE_URL_MIGRATIONS;
  if (!url) {
    console.error("Defina DATABASE_URL_MIGRATIONS (papel dono).");
    process.exit(1);
  }
  migrar(url, { somenteStatus: process.argv.includes("--status") }).catch((e: Error) => {
    console.error(e.message);
    process.exit(1);
  });
}
