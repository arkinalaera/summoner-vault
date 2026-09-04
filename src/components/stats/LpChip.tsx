import { ChevronsDown, ChevronsUp } from "lucide-react";
import { rankLabel, type LpAttribution } from "@/lib/progress";
import { formatSigned } from "@/lib/format";
import { cn } from "@/lib/utils";

interface LpChipProps {
  attribution: LpAttribution;
  className?: string;
}

/**
 * LP moved by one ranked game, as read from the rank snapshots around it. Exact movements
 * are coloured by direction; a game synced together with others shows the group total,
 * muted, because the split between them is unknown.
 */
export function LpChip({ attribution: a, className }: LpChipProps) {
  const from = rankLabel(a.before.tier, a.before.division);
  const to = rankLabel(a.after.tier, a.after.division);
  const chips: React.ReactNode[] = [];

  if (a.lp !== null) {
    chips.push(
      <span
        key="lp"
        className={cn("rounded px-1.5 py-0.5 text-[11px] font-semibold tnum", a.lp > 0 ? "bg-win/15 text-win" : a.lp < 0 ? "bg-loss/15 text-loss" : "bg-elevated text-muted-foreground")}
        title={`${from} ${a.before.lp} LP → ${to} ${a.after.lp} LP`}
      >
        {formatSigned(a.lp)} LP
      </span>,
    );
  } else if (a.group) {
    chips.push(
      <span
        key="lp"
        className="rounded bg-elevated px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground tnum"
        title={`Synced after ${a.group.games} games: ${formatSigned(a.group.total)} LP in total, individual gains unknown`}
      >
        {formatSigned(a.group.total)} LP <span className="opacity-70">/{a.group.games}</span>
      </span>,
    );
  }

  if (a.change === "promoted") {
    chips.push(
      <span key="change" className="inline-flex items-center gap-0.5 rounded bg-brass/15 px-1.5 py-0.5 text-[10px] font-semibold text-brass" title={`${from} → ${to}`}>
        <ChevronsUp className="h-3 w-3" />
        Promoted
      </span>,
    );
  } else if (a.change === "demoted") {
    chips.push(
      <span key="change" className="inline-flex items-center gap-0.5 rounded bg-elevated px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground" title={`${from} → ${to}`}>
        <ChevronsDown className="h-3 w-3" />
        Demoted
      </span>,
    );
  }

  if (chips.length === 0) return null;
  return <span className={cn("inline-flex items-center gap-1", className)}>{chips}</span>;
}
