import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type StatTone = "default" | "brass" | "win" | "loss" | "warning" | "primary";

interface StatTileProps {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  tone?: StatTone;
  /** Optional trailing element (sparkline, delta chip…) */
  aside?: ReactNode;
  className?: string;
  size?: "sm" | "md";
}

const toneClass: Record<StatTone, string> = {
  default: "text-foreground",
  brass: "text-brass",
  win: "text-win",
  loss: "text-loss",
  warning: "text-warning",
  primary: "text-primary",
};

export function StatTile({ label, value, hint, icon: Icon, tone = "default", aside, className, size = "md" }: StatTileProps) {
  return (
    <div className={cn("surface-muted flex items-start justify-between gap-3", size === "md" ? "px-4 py-3.5" : "px-3 py-2.5", className)}>
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          {Icon && <Icon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />}
          <span className="eyebrow truncate">{label}</span>
        </div>
        <div className={cn("mt-1 font-display font-semibold leading-none", size === "md" ? "text-2xl" : "text-lg", toneClass[tone])}>{value}</div>
        {hint && <div className="mt-1.5 text-xs text-muted-foreground">{hint}</div>}
      </div>
      {aside && <div className="shrink-0 self-center">{aside}</div>}
    </div>
  );
}
