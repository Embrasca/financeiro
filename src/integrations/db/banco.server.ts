/**
 * Acesso ao banco por requisição (funções da Vercel + Neon).
 *
 * Cada operação: Pool WebSocket novo → BEGIN → set_config('app.sessao'|'app.ip'|
 * 'app.user_agent', ..., true) → fn → COMMIT/ROLLBACK → encerra o pool.
 * Usuário e perfis são derivados da sessão DENTRO do banco (migração 0002),
 * e as políticas RLS/triggers aplicam as regras.
 *
 * Consultas SEMPRE parametrizadas ($1, $2...). Nunca concatene SQL.
 */
import { Pool as PoolNeon } from "@neondatabase/serverless";
import { exigir } from "@/lib/server/env.server";

export interface Consulta {
  query<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: T[]; rowCount: number | null }>;
}

interface ClienteLiberavel extends Consulta {
  release(): void;
}

export interface PoolLike {
  connect(): Promise<ClienteLiberavel>;
  end(): Promise<void>;
}

export interface ContextoBanco {
  /** Hash HMAC da sessão (ou null para operações sem usuário, ex.: login). */
  sessaoHash: string | null;
  ip?: string | null;
  userAgent?: string | null;
}

type FabricaPool = () => PoolLike;

const ehLocal = (url: string) => /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url);

/**
 * Produção/testes: Pool WebSocket do Neon (WebSocket nativo do Node 22). Desenvolvimento com Postgres local:
 * driver `pg` (importado só quando import.meta.env.DEV — fora do bundle publicado).
 */
let fabrica: FabricaPool = () => {
  const url = exigir("DATABASE_URL");
  if (import.meta.env.DEV && ehLocal(url)) return poolLocal(url);
  return new PoolNeon({ connectionString: url, max: 1 }) as unknown as PoolLike;
};

function poolLocal(url: string): PoolLike {
  const carregando = import("pg").then(
    (m) => new m.default.Pool({ connectionString: url, max: 1 }),
  );
  return {
    connect: async () => (await carregando).connect() as unknown as Promise<ClienteLiberavel>,
    end: async () => (await carregando).end(),
  };
}

/** Somente testes: troca o driver (ex.: `pg` contra Postgres local). */
export function definirFabricaPool(f: FabricaPool) {
  fabrica = f;
}

export async function comTransacao<T>(
  ctx: ContextoBanco,
  fn: (c: Consulta) => Promise<T>,
): Promise<T> {
  const pool = fabrica();
  let cliente: ClienteLiberavel | undefined;
  try {
    cliente = await pool.connect();
    await cliente.query("BEGIN");
    await cliente.query(
      `SELECT set_config('app.sessao', $1, true),
              set_config('app.ip', $2, true),
              set_config('app.user_agent', $3, true)`,
      [ctx.sessaoHash ?? "", ctx.ip ?? "", (ctx.userAgent ?? "").slice(0, 400)],
    );
    const resultado = await fn(cliente);
    await cliente.query("COMMIT");
    return resultado;
  } catch (e) {
    await cliente?.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    cliente?.release();
    await pool.end().catch(() => {});
  }
}

/** Funções SECURITY DEFINER que não dependem de sessão (login, validação de sessão). */
export async function semSessao<T>(
  fn: (c: Consulta) => Promise<T>,
  ctx: Omit<ContextoBanco, "sessaoHash"> = {},
) {
  return comTransacao({ ...ctx, sessaoHash: null }, fn);
}
