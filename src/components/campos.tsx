import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

/** Rótulo + campo + dica (padrão da referência). */
export function Field({
  label,
  children,
  hint,
  htmlFor,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
  htmlFor?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label
        htmlFor={htmlFor}
        className="text-xs font-medium uppercase tracking-wider text-muted-foreground"
      >
        {label}
      </Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

interface KpiTileProps {
  label: string;
  value: string | number;
  unit?: string;
  highlight?: boolean;
  progress?: number;
}

export function KpiTile({ label, value, unit, highlight, progress }: KpiTileProps) {
  return (
    <div
      className={cn(
        "rounded-xl border p-4",
        highlight ? "border-2 border-success/30 bg-success/5" : "border-border bg-card",
      )}
    >
      <div
        className={cn(
          "text-xs uppercase tracking-wider font-medium",
          highlight ? "text-success" : "text-muted-foreground",
        )}
      >
        {label}
      </div>
      <div
        className={cn(
          "mt-1 text-2xl font-display font-semibold tabular-nums",
          highlight && "text-success",
        )}
      >
        {value} {unit && <span className="text-sm text-muted-foreground font-normal">{unit}</span>}
      </div>
      {progress !== undefined && <Progress value={progress} className="h-1.5 mt-2" />}
    </div>
  );
}
