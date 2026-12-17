import { Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

/** Explicação que não ocupa espaço: um "i" pequeno que mostra o texto ao passar o mouse. */
export function InfoTip({
  children,
  rotulo = "Mais informações",
}: {
  children: React.ReactNode;
  rotulo?: string;
}) {
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={rotulo}
            className="inline-grid size-4 place-items-center rounded-full text-muted-foreground hover:text-foreground"
          >
            <Info className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent className="max-w-64 text-left">{children}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
