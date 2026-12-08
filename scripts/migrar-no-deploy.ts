/**
 * Roda no build da Vercel (vercel.json › buildCommand), antes do build do app.
 * - Deploy de produção do projeto (VERCEL_ENV=production): aplica as migrations
 *   pendentes com DATABASE_URL_MIGRATIONS (variável do projeto na Vercel,
 *   somente no ambiente Production). Sem a variável, o build falha: nunca
 *   publica código novo sobre um banco desatualizado.
 * - Preview e desenvolvimento: não toca no banco.
 */
import { migrar } from "./migrar";

const ambiente = process.env.VERCEL_ENV;
if (ambiente !== "production") {
  console.log(`migrations: ignoradas (VERCEL_ENV=${ambiente ?? "local"}).`);
  process.exit(0);
}
const url = process.env.DATABASE_URL_MIGRATIONS;
if (!url) {
  console.error(
    "Build recusado: defina DATABASE_URL_MIGRATIONS nas variáveis do projeto na Vercel (Production).",
  );
  process.exit(1);
}
migrar(url).catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
