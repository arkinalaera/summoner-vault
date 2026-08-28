import { Hourglass } from "lucide-react";
import { getDecayInfo } from "@/lib/decay";
import { cn } from "@/lib/utils";

interface DecayPillProps {
  soloDays?: number;
  flexDays?: number;
  lastUpdated?: string;
  className?: string;
}

export function decayTone(days: number): "loss" | "warning" | "caution" | "ok" {
  if (days <= 3) return "loss";
  if (days <= 7) return "warning";
  if (days <= 14) return "caution";
  return "ok";
}

const toneClass = {
  loss: "border-loss/40 bg-loss/15 text-loss",
  warning: "border-warning/40 bg-warning/15 text-warning",
  caution: "border-caution/40 bg-caution/10 text-caution",
  ok: "border-border bg-elevated text-muted-foreground",
};

/** Compact decay indicator for both queues. Renders nothing when no decay data exists. */
export function DecayPill({ soloDays, flexDays, lastUpdated, className }: DecayPillProps) {
  const solo = getDecayInfo(soloDays, lastUpdated);
  const flex = getDecayInfo(flexDays, lastUpdated);
  const parts: { label: string; days: number; estimate: boolean }[] = [];
  if (solo.days !== undefined && solo.days >= 0) parts.push({ label: "Solo", days: solo.days, estimate: solo.isEstimate });
  if (flex.days !== undefined && flex.days >= 0) parts.push({ label: "Flex", days: flex.days, estimate: flex.isEstimate });
  if (parts.length === 0) return null;

  const worst = Math.min(...parts.map((p) => p.days));
  const tone = decayTone(worst);
  const title = parts.map((p) => `${p.label}: ${p.estimate ? "about " : ""}${p.days} day${p.days === 1 ? "" : "s"} until decay`).join(" · ");

  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[11px] font-medium tnum", toneClass[tone], className)}
      title={title}
    >
      <Hourglass className="h-3 w-3" aria-hidden />
      <span className="sr-only">Decay</span>
      {parts.map((p, i) => (
        <span key={p.label} className="whitespace-nowrap">
          {i > 0 && <span className="mx-0.5 opacity-50">·</span>}
          {p.label} {p.estimate ? "~" : ""}
          {p.days}d
        </span>
      ))}
    </span>
  );
}
