/**
 * Variáveis de ambiente do servidor, validadas. Segredos vêm das variáveis de
 * ambiente da Vercel (produção/testes) ou do `.env.local` (local) — nunca de VITE_* nem do bundle do cliente.
 */
import { z } from "zod";

const opcional = z.string().trim().min(1).optional().catch(undefined);

const esquema = z.object({
  APP_ENV: z.enum(["development", "production"]).default("production"),
  AMBIENTE: z.enum(["testes", "producao", "pessoal"]).default("testes"),
  APP_URL: z.string().url().optional().catch(undefined),
  DEV_LOGIN: opcional,
  DATABASE_URL: opcional,
  ENTRA_TENANT_ID: opcional,
  ENTRA_CLIENT_ID: opcional,
  ENTRA_CLIENT_SECRET: opcional,
  ENTRA_REDIRECT_URI: opcional,
  GRAPH_SITE_ID: opcional,
  GRAPH_LIBRARY: opcional,
  SESSION_SECRET: opcional,
  /** A Vercel envia em `Authorization: Bearer` nas chamadas do Vercel Cron. */
  CRON_SECRET: opcional,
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
