import { Hourglass } from "lucide-react";
import { accountDecay, type AccountDecayFields, type DecayInfo } from "@/lib/decay";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";

interface DecayPillProps {
  account: AccountDecayFields;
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

function part(label: string, decay: DecayInfo): { label: string; text: string; days: number | null; title: string } | null {
  if (decay.isStale) return { label, text: "?", days: null, title: `${label}: last reading too old to count from` };
  if (decay.days === undefined || decay.days < 0) return null;
  return {
    label,
    text: `${decay.isEstimate ? "~" : ""}${decay.days}d`,
    days: decay.days,
    title: `${label}: ${decay.isEstimate ? "about " : ""}${decay.days} day${decay.days === 1 ? "" : "s"} until decay${decay.isExact ? " (exact)" : ""}`,
  };
}

/** Compact decay indicator for both queues. Renders nothing when the account does not decay. */
export function DecayPill({ account, className }: DecayPillProps) {
  const parts = [part("Solo", accountDecay(account, "solo")), part("Flex", accountDecay(account, "flex"))].filter(
    (p): p is NonNullable<typeof p> => p !== null,
  );
  if (parts.length === 0) return null;

  const known = parts.map((p) => p.days).filter((d): d is number => d !== null);
  const tone = known.length ? decayTone(Math.min(...known)) : "ok";
  const stale = known.length === 0;
  const suffix = account.decayLastUpdated ? ` · read ${formatRelative(account.decayLastUpdated)}` : "";

  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[11px] font-medium tnum", toneClass[tone], stale && "opacity-70", className)}
      title={`${parts.map((p) => p.title).join(" · ")}${suffix}`}
    >
      <Hourglass className="h-3 w-3" aria-hidden />
      <span className="sr-only">Decay</span>
      {parts.map((p, i) => (
        <span key={p.label} className="whitespace-nowrap">
          {i > 0 && <span className="mx-0.5 opacity-50">·</span>}
          {p.label} {p.text}
        </span>
      ))}
    </span>
  );
}
