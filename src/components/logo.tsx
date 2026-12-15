import logoUrl from "@/assets/logo.svg";
import { cn } from "@/lib/utils";

/** Marca EMBRASCA.FINANCEIRO — mesmo padrão da EMBRASCA.CRM (ícone verde + nome + produto em azul). */
export function Logo({
  className,
  tamanho = "md",
}: {
  className?: string;
  tamanho?: "sm" | "md" | "lg";
}) {
  const grande = tamanho === "lg";
  return (
    <span className={cn("inline-flex items-center gap-2 select-none max-w-full", className)}>
      <img
        src={logoUrl}
        alt=""
        className={grande ? "size-10" : tamanho === "sm" ? "size-7" : "size-8"}
      />
      <span
        className={cn(
          "font-extrabold tracking-tight leading-none whitespace-nowrap",
          grande ? "text-2xl" : tamanho === "sm" ? "text-[14px]" : "text-[17px]",
        )}
      >
        <span className="text-foreground">EMBRASCA</span>
        <span className="text-primary">.FINANCEIRO</span>
      </span>
      <span className="sr-only">Embrasca Financeiro</span>
    </span>
  );
}
