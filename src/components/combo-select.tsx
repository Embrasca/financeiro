import { Check, ChevronDown, Loader2, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface OpcaoCombo {
  id: string;
  nome: string;
  dica?: string;
}

const semAcento = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/**
 * Lista com busca para escolher um cadastro (padrão do CRM): se o que foi digitado não
 * existe, aparece "+ Adicionar novo" e o item é criado e já escolhido.
 */
export function ComboSelect({
  id,
  valor,
  opcoes,
  aoEscolher,
  aoCriar,
  placeholder = "Escolher…",
  rotuloCriar = "Adicionar novo",
  vazio = "Nada encontrado.",
  limpavel = false,
  desabilitado = false,
  className,
}: {
  id?: string;
  valor: string;
  opcoes: OpcaoCombo[];
  aoEscolher: (id: string) => void;
  /** Cria com o texto digitado e devolve o id novo (a lista de opções deve ser recarregada). */
  aoCriar?: (nome: string) => Promise<string | null>;
  placeholder?: string;
  rotuloCriar?: string;
  vazio?: string;
  limpavel?: boolean;
  desabilitado?: boolean;
  className?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const [criando, setCriando] = useState(false);
  const atual = opcoes.find((o) => o.id === valor);
  const termo = busca.trim();
  const filtradas = useMemo(() => {
    const t = semAcento(termo);
    return t ? opcoes.filter((o) => semAcento(o.nome).includes(t)) : opcoes;
  }, [opcoes, termo]);
  const igualExato = opcoes.some((o) => semAcento(o.nome) === semAcento(termo));

  function escolher(novo: string) {
    aoEscolher(novo);
    setAberto(false);
    setBusca("");
  }

  async function criar() {
    if (!aoCriar || criando) return;
    setCriando(true);
    try {
      const novo = await aoCriar(termo);
      if (novo) escolher(novo);
    } finally {
      setCriando(false);
    }
  }

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          disabled={desabilitado}
          className={cn(
            "flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 text-sm text-left disabled:opacity-50",
            className,
          )}
        >
          <span className={cn("truncate", !atual && "text-muted-foreground/60")}>
            {atual?.nome ?? placeholder}
          </span>
          <ChevronDown className="size-4 shrink-0 opacity-60" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] min-w-64 p-2">
        <input
          autoFocus
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (filtradas.length === 1) escolher(filtradas[0]!.id);
            else if (aoCriar && termo.length >= 2 && !igualExato && filtradas.length === 0)
              void criar();
          }}
          placeholder="Buscar ou digitar um novo…"
          className="mb-2 h-8 w-full rounded-md border border-input bg-background px-2 text-sm"
        />
        <div className="max-h-56 overflow-y-auto" role="listbox">
          {limpavel && valor && (
            <button
              type="button"
              className="w-full rounded px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent"
              onClick={() => escolher("")}
            >
              Nenhum
            </button>
          )}
          {filtradas.map((o) => (
            <button
              key={o.id}
              type="button"
              role="option"
              aria-selected={o.id === valor}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent"
              onClick={() => escolher(o.id)}
            >
              <Check
                className={cn("size-4 shrink-0", o.id === valor ? "opacity-100" : "opacity-0")}
              />
              <span className="truncate">{o.nome}</span>
              {o.dica && <span className="ml-auto text-xs text-muted-foreground">{o.dica}</span>}
            </button>
          ))}
          {filtradas.length === 0 && !aoCriar && (
            <p className="px-2 py-1.5 text-sm text-muted-foreground">{vazio}</p>
          )}
          {aoCriar && termo.length >= 2 && !igualExato && (
            <button
              type="button"
              disabled={criando}
              className="mt-1 flex w-full items-center gap-2 rounded border-t px-2 py-2 text-left text-sm font-medium text-primary hover:bg-accent"
              onClick={() => void criar()}
            >
              {criando ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              {rotuloCriar}: “{termo}”
            </button>
          )}
          {aoCriar && termo.length < 2 && filtradas.length === 0 && (
            <p className="px-2 py-1.5 text-sm text-muted-foreground">
              Digite o nome para adicionar.
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
