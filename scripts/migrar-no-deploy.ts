/**
 * Roda no build da Vercel (vercel.json › buildCommand), antes do build do app.
 * - Deploy de produção do projeto (VERCEL_ENV=production): se a variável
 *   DATABASE_URL_MIGRATIONS existir na Vercel (só em Production), aplica as
 *   migrations pendentes; se não existir, segue sem tocar no banco.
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
  // Sem a variável, o build segue: as migrations são aplicadas direto no Neon
  // (o controle em _migracoes impede reaplicar). Ver docs/OPERACAO.md › Deploy.
  console.log(
    "migrations: DATABASE_URL_MIGRATIONS não definida na Vercel; nada aplicado no build.",
  );
  process.exit(0);
}
migrar(url).catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
