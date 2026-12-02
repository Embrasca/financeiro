import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { competenciaDe, deslocarCompetencia } from "@/lib/dominio/competencia";
import { listarPeriodos, type SituacaoPeriodo } from "@/lib/periodos.functions";
import { useUsuario } from "@/lib/usuario";

interface Ctx {
  competencia: string;
  setCompetencia: (c: string) => void;
  situacao: SituacaoPeriodo;
  opcoes: { competencia: string; situacao: SituacaoPeriodo }[];
}

const CompetenciaCtx = createContext<Ctx | null>(null);
const CHAVE = "embrasca.competencia";
const EVENTO = "embrasca:competencia";

// Competência escolhida fica no localStorage; no SSR vale o mês corrente.
function assinar(aoMudar: () => void) {
  window.addEventListener("storage", aoMudar);
  window.addEventListener(EVENTO, aoMudar);
  return () => {
    window.removeEventListener("storage", aoMudar);
    window.removeEventListener(EVENTO, aoMudar);
  };
}
function lerSalva(): string | null {
  const v = window.localStorage.getItem(CHAVE);
  return v && /^\d{4}-\d{2}-01$/.test(v) ? v : null;
}
function salvar(c: string) {
  window.localStorage.setItem(CHAVE, c);
  window.dispatchEvent(new Event(EVENTO));
}

export function CompetenciaProvider({ children }: { children: ReactNode }) {
  const { pode } = useUsuario();
  const listar = useServerFn(listarPeriodos);
  const periodos = useQuery({
    queryKey: ["periodos"],
    queryFn: () => listar(),
    enabled: pode("financeiro.ler"),
  });
  const atual = competenciaDe();
  const salva = useSyncExternalStore(assinar, lerSalva, () => null);
  const competencia = salva ?? atual;

  const valor = useMemo<Ctx>(() => {
    const registrados = new Map((periodos.data ?? []).map((p) => [p.competencia, p.situacao]));
    // Últimos 12 meses + próximo, mais os registrados.
    const lista = new Set<string>([deslocarCompetencia(atual, 1)]);
    for (let i = 0; i < 12; i++) lista.add(deslocarCompetencia(atual, -i));
    for (const c of registrados.keys()) lista.add(c);
    const opcoes = [...lista]
      .sort()
      .reverse()
      .map((c) => ({ competencia: c, situacao: registrados.get(c) ?? ("aberto" as const) }));
    return {
      competencia,
      setCompetencia: salvar,
      situacao: registrados.get(competencia) ?? "aberto",
      opcoes,
    };
  }, [competencia, periodos.data, atual]);

  return <CompetenciaCtx.Provider value={valor}>{children}</CompetenciaCtx.Provider>;
}

export function useCompetencia() {
  const ctx = useContext(CompetenciaCtx);
  if (!ctx) throw new Error("useCompetencia deve ser usado dentro de CompetenciaProvider");
  return ctx;
}

export const ROTULO_SITUACAO: Record<SituacaoPeriodo, string> = {
  aberto: "Aberto",
  em_fechamento: "Em fechamento",
  fechado: "Fechado",
};
