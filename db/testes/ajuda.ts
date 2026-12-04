import { randomBytes } from "node:crypto";
import pg from "pg";
import { afterAll } from "vitest";
import { urls } from "./preparar";

export type Perfil = "financeiro" | "aprovador" | "contador" | "ti";

const pools = new Map<string, pg.Pool>();
function pool(url: string) {
  let p = pools.get(url);
  if (!p) {
    p = new pg.Pool({ connectionString: url, max: 4 });
    pools.set(url, p);
  }
  return p;
}
afterAll(async () => {
  const todos = [...pools.values()];
  pools.clear();
  await Promise.all(todos.map((p) => p.end()));
});

export const runtime = () => pool(urls().runtime);
export const dono = () => pool(urls().dono);

/**
 * Cadastra (como dono do banco) e faz o "login" pelo mesmo caminho da aplicação
 * (usuario_entrar → sessao_criar). Devolve o hash da sessão.
 */
export async function criarSessao(
  perfis: Perfil[],
  apelido = perfis.join("-") || "sem-perfil",
  opcoes: { administrador?: boolean } = {},
) {
  const email = `${apelido}@teste.local`;
  await dono().query("SELECT public.usuario_definir_pelo_dono($1, $2, $3::perfil[], $4)", [
    email,
    `Usuário ${apelido}`,
    `{${perfis.join(",")}}`,
    opcoes.administrador ?? false,
  ]);
  const p = runtime();
  const { rows } = await p.query<{ usuario_id: string; situacao: string }>(
    "SELECT * FROM public.usuario_entrar($1, $2)",
    [`teste-${apelido}`, email],
  );
  const usuarioId = rows[0]!.usuario_id;
  const hash = randomBytes(32).toString("hex");
  if (rows[0]!.situacao === "ok") {
    await p.query("SELECT public.sessao_criar($1, $2, '127.0.0.1', 'vitest')", [usuarioId, hash]);
  }
  return { hash, usuarioId, situacao: rows[0]!.situacao };
}

/** Executa fn numa transação do app_runtime com o contexto da sessão. */
export async function comSessao<T>(
  hash: string | null,
  fn: (c: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const c = await runtime().connect();
  try {
    await c.query("BEGIN");
    if (hash) await c.query("SELECT set_config('app.sessao', $1, true)", [hash]);
    await c.query("SELECT set_config('app.ip', '127.0.0.1', true)");
    const r = await fn(c);
    await c.query("COMMIT");
    return r;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** Como comSessao, para perfis: cria a sessão na hora. */
export async function como<T>(
  perfis: Perfil[],
  fn: (c: pg.PoolClient) => Promise<T>,
  apelido?: string,
) {
  const { hash } = await criarSessao(perfis, apelido);
  return comSessao(hash, fn);
}

/** Espera que a promessa falhe com o SQLSTATE indicado. */
export async function falhaCom(p: Promise<unknown>, codigo: string) {
  try {
    await p;
  } catch (e) {
    const atual = (e as { code?: string }).code;
    if (atual !== codigo) {
      throw new Error(`Esperava SQLSTATE ${codigo}, veio ${atual}: ${(e as Error).message}`, {
        cause: e,
      });
    }
    return;
  }
  throw new Error(`Esperava falha com SQLSTATE ${codigo}, mas a operação foi aceita.`);
}

let seq = 0;
export const unico = (prefixo: string) =>
  `${prefixo}${Date.now().toString(36)}${(seq++).toString(36)}`;

/** Cria uma conta contábil (como contador) e devolve o id. */
export async function criarConta(
  opts: { tipo?: "analitica" | "sintetica"; natureza?: "D" | "C"; ativa?: boolean } = {},
) {
  const cod = unico("C");
  const classe = `9.${Date.now() % 100000}.${seq++}`;
  return como(["contador"], async (c) => {
    const { rows } = await c.query<{ id: string }>(
      `INSERT INTO contas_contabeis (codigo_reduzido, classificacao, descricao, natureza, tipo, ativa)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [
        cod,
        classe,
        `Conta ${cod}`,
        opts.natureza ?? "D",
        opts.tipo ?? "analitica",
        opts.ativa ?? true,
      ],
    );
    return rows[0]!.id;
  });
}
