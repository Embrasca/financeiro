// Tipos mínimos dos bindings usados (sem depender de @cloudflare/workers-types).
interface RateLimit {
  limit(opcoes: { key: string }): Promise<{ success: boolean }>;
}

declare module "cloudflare:workers" {
  export const env: Env;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

interface ScheduledController {
  readonly scheduledTime: number;
  readonly cron: string;
  noRetry(): void;
}
