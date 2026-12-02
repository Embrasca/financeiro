/**
 * Variáveis de ambiente do servidor, validadas. Segredos vêm de `wrangler secret`
 * (produção) ou `.dev.vars` (local) — nunca de VITE_* nem do bundle do cliente.
 */
import { z } from "zod";

const opcional = z.string().trim().min(1).optional().catch(undefined);

const esquema = z.object({
  APP_ENV: z.enum(["development", "production"]).default("production"),
  AMBIENTE: z.enum(["testes", "producao"]).default("testes"),
  APP_URL: z.string().url().optional().catch(undefined),
  DEV_LOGIN: opcional,
  DATABASE_URL: opcional,
  ENTRA_TENANT_ID: opcional,
  ENTRA_CLIENT_ID: opcional,
  ENTRA_CLIENT_SECRET: opcional,
  ENTRA_REDIRECT_URI: opcional,
  ENTRA_GROUP_FINANCEIRO: opcional,
  ENTRA_GROUP_APROVADORES: opcional,
  ENTRA_GROUP_CONTADOR: opcional,
  ENTRA_GROUP_TI: opcional,
  GRAPH_SITE_ID: opcional,
  SESSION_SECRET: opcional,
  ALERT_TEAMS_WEBHOOK_URL: opcional,
  ALERT_MAIL_FROM: opcional,
});

export type Ambiente = z.infer<typeof esquema>;

export function ambiente(): Ambiente {
  return esquema.parse(process.env);
}

/** Lê uma variável obrigatória; erro genérico ao usuário, detalhe só no log. */
export function exigir<K extends keyof Ambiente>(chave: K): NonNullable<Ambiente[K]> {
  const v = ambiente()[chave];
  if (v === undefined || v === null || v === "") {
    throw new Error(`Configuração ausente: ${String(chave)}`);
  }
  return v as NonNullable<Ambiente[K]>;
}

/** Login de teste: SOMENTE com APP_ENV=development E DEV_LOGIN=true (e nunca no build). */
export function devLoginHabilitado(): boolean {
  if (!import.meta.env.DEV) return false;
  const a = ambiente();
  return a.APP_ENV === "development" && a.DEV_LOGIN === "true";
}
