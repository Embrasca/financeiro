import { Lock, LockOpen, Hourglass } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ROTULO_SITUACAO, useCompetencia } from "@/lib/competencia-context";
import { MESES, partesCompetencia } from "@/lib/dominio/competencia";
import { cn } from "@/lib/utils";

const ESTILO = {
  aberto: { cls: "bg-success/15 text-success", Icone: LockOpen },
  em_fechamento: { cls: "bg-warning/20 text-warning-foreground", Icone: Hourglass },
  fechado: { cls: "bg-muted text-muted-foreground", Icone: Lock },
} as const;

function rotulo(c: string) {
  const { ano, mes } = partesCompetencia(c);
  return `${MESES[mes - 1]} de ${ano}`;
}

export function SeletorCompetencia() {
  const { competencia, setCompetencia, situacao, opcoes } = useCompetencia();
  const { cls, Icone } = ESTILO[situacao];
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted-foreground">Competência</div>
      <div className="flex items-center gap-2 mt-0.5">
        <Select value={competencia} onValueChange={setCompetencia}>
          <SelectTrigger className="h-9 w-[250px]" aria-label="Competência">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {opcoes.map((o) => (
              <SelectItem key={o.competencia} value={o.competencia}>
                {rotulo(o.competencia)} · {ROTULO_SITUACAO[o.situacao]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span
          className={cn(
            "inline-flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-full whitespace-nowrap",
            cls,
          )}
        >
          <Icone className="size-3" /> {ROTULO_SITUACAO[situacao]}
        </span>
      </div>
    </div>
  );
}
