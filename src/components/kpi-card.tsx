import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";

interface KpiCardProps {
  label: string;
  value: string;
  unit?: string;
  delta?: string;
  trend?: "up" | "down" | "neutral";
  icon: LucideIcon;
  accent?: "primary" | "success" | "warning" | "info";
  caption?: string;
}

const accentMap = {
  primary: "bg-primary/10 text-primary",
  success: "bg-success/15 text-success",
  warning: "bg-warning/20 text-warning-foreground",
  info: "bg-chart-2/15 text-chart-2",
};

export function KpiCard({
  label,
  value,
  unit,
  delta,
  trend,
  icon: Icon,
  accent = "primary",
  caption,
}: KpiCardProps) {
  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-soft hover:shadow-elevated transition-shadow">
      <div className="flex items-start justify-between">
        <div className={cn("size-10 rounded-lg grid place-items-center", accentMap[accent])}>
          <Icon className="size-5" />
        </div>
        {delta && (
          <span
            className={cn(
              "text-xs font-medium px-2 py-0.5 rounded-full",
              trend === "up" && "bg-success/15 text-success",
              trend === "down" && "bg-destructive/15 text-destructive",
              trend === "neutral" && "bg-muted text-muted-foreground",
            )}
          >
            {delta}
          </span>
        )}
      </div>
      <div className="mt-4 text-xs uppercase tracking-wider text-muted-foreground font-medium">
        {label}
      </div>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span className="text-3xl font-display font-semibold tracking-tight text-foreground">
          {value}
        </span>
        {unit && <span className="text-sm text-muted-foreground">{unit}</span>}
      </div>
      {caption && <div className="mt-2 text-xs text-muted-foreground">{caption}</div>}
    </div>
  );
}
