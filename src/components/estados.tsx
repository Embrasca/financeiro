import { AlertTriangle, Inbox, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

export function Carregando({ texto = "Carregando…" }: { texto?: string }) {
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
      <Loader2 className="size-4 animate-spin" /> {texto}
    </div>
  );
}

export function Vazio({
  titulo,
  descricao,
  acao,
}: {
  titulo: string;
  descricao?: string;
  acao?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-card/60 p-8 text-center space-y-2">
      <Inbox className="mx-auto size-8 text-muted-foreground/60" />
      <div className="font-display font-semibold">{titulo}</div>
      {descricao && <p className="text-sm text-muted-foreground">{descricao}</p>}
      {acao && <div className="pt-2">{acao}</div>}
    </div>
  );
}

export function ErroCarregamento({
  erro,
  tentarDeNovo,
}: {
  erro: unknown;
  tentarDeNovo?: () => void;
}) {
  const msg = erro instanceof Error ? erro.message : "Não foi possível carregar os dados.";
  return (
    <div
      className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive flex items-center gap-3"
      role="alert"
    >
      <AlertTriangle className="size-4 shrink-0" />
      <span className="flex-1">{msg}</span>
      {tentarDeNovo && (
        <Button size="sm" variant="outline" onClick={tentarDeNovo}>
          Tentar de novo
        </Button>
      )}
    </div>
  );
}

/** Cabeçalho de página (título + subtítulo + ações). */
export function CabecalhoPagina({
  titulo,
  subtitulo,
  icone: Icone,
  acoes,
}: {
  titulo: string;
  subtitulo?: string;
  icone?: React.ComponentType<{ className?: string }>;
  acoes?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex items-center gap-4">
        {Icone && (
          <div className="size-12 rounded-xl grid place-items-center bg-primary/10 text-primary">
            <Icone className="size-6" />
          </div>
        )}
        <div>
          <h1 className="text-3xl font-display font-semibold tracking-tight">{titulo}</h1>
          {subtitulo && <p className="text-muted-foreground mt-0.5">{subtitulo}</p>}
        </div>
      </div>
      {acoes && <div className="flex flex-wrap gap-2">{acoes}</div>}
    </div>
  );
}
