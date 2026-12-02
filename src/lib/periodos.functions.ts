import { createServerFn } from "@tanstack/react-start";
import { comPerfil } from "@/lib/middleware";

export type SituacaoPeriodo = "aberto" | "em_fechamento" | "fechado";

/** Competências conhecidas (registradas) com a situação de cada uma. */
export const listarPeriodos = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .handler(async ({ context }) => {
    return context.banco(async (c) => {
      const { rows } = await c.query<{ competencia: string; situacao: SituacaoPeriodo }>(
        `SELECT to_char(competencia, 'YYYY-MM-DD') AS competencia, situacao
         FROM periodos ORDER BY competencia DESC LIMIT 60`,
      );
      return rows;
    });
  });
