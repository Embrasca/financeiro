/**
 * Rotinas agendadas (Cron Triggers do wrangler.jsonc). Cada rotina roda com uma
 * sessão técnica curta do usuário "Sistema" (perfil 'sistema', políticas estreitas)
 * e registra início/fim/falha em execucoes_rotina — visível em Admin › Saúde.
 */
import { comTransacao, semSessao, type Consulta } from "@/integrations/db/banco.server";
import { log } from "@/lib/server/log.server";

type Rotina = "caixa_entrada" | "alertas" | "resumo_semanal";

const ROTINA_POR_CRON: Record<string, Rotina> = {
  "*/15 * * * *": "caixa_entrada",
  "*/5 * * * *": "alertas",
  "0 11 * * 1": "resumo_semanal",
};

/** Implementações registradas pelas fases 2 e 3. */
const IMPLEMENTACOES: Partial<Record<Rotina, (banco: Consulta) => Promise<string>>> = {};

export async function executarRotinaAgendada(cron: string): Promise<void> {
  const rotina = ROTINA_POR_CRON[cron];
  if (!rotina) {
    log("aviso", "cron_desconhecido", { cron });
    return;
  }
  const fn = IMPLEMENTACOES[rotina];
  if (!fn) {
    log("info", "rotina_ainda_nao_implementada", { rotina });
    return;
  }
  const { rows } = await semSessao((c) =>
    c.query<{ hash: string }>("SELECT public.sessao_sistema_abrir() AS hash"),
  );
  const hash = rows[0]!.hash;
  const banco = <T>(f: (c: Consulta) => Promise<T>) =>
    comTransacao({ sessaoHash: hash, userAgent: "cron" }, f);
  const id = await banco(async (c) => {
    const r = await c.query<{ id: string }>(
      "INSERT INTO execucoes_rotina (rotina) VALUES ($1) RETURNING id",
      [rotina],
    );
    return r.rows[0]!.id;
  });
  try {
    const mensagem = await banco(fn);
    await banco((c) =>
      c.query(
        "UPDATE execucoes_rotina SET status = 'sucesso', fim = now(), mensagem = $2 WHERE id = $1",
        [id, mensagem],
      ),
    );
  } catch (erro) {
    log("erro", "rotina_falhou", { rotina, erro });
    await banco((c) =>
      c.query(
        "UPDATE execucoes_rotina SET status = 'falha', fim = now(), mensagem = 'Falha na execução (ver logs)' WHERE id = $1",
        [id],
      ),
    ).catch(() => {});
  }
}
