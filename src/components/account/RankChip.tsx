import type { RankDivision, RankTier } from "@/types/account";
import { Flame, Hourglass } from "lucide-react";
import { formatRank, rankEmblemUrl, tierToken, winrate } from "@/lib/rank";
import { formatPercent, formatRelative } from "@/lib/format";
import type { DecayInfo } from "@/lib/decay";
import { decayTone } from "@/components/account/DecayPill";
import { cn } from "@/lib/utils";

interface RankChipProps {
  queue: "Solo" | "Flex";
  tier: RankTier | undefined;
  division?: RankDivision;
  lp?: number;
  wins?: number;
  losses?: number;
  hotStreak?: boolean;
  /** Decay state of this queue, from `accountDecay(account, "solo" | "flex")`. */
  decay?: DecayInfo;
  /** Date of the stored decay reading, shown in the tooltip. */
  decayUpdatedAt?: string;
  className?: string;
  size?: "sm" | "md";
}

const tierText: Record<string, string> = {
  unranked: "text-tier-unranked",
  iron: "text-tier-iron",
  bronze: "text-tier-bronze",
  silver: "text-tier-silver",
  gold: "text-tier-gold",
  platinum: "text-tier-platinum",
  emerald: "text-tier-emerald",
  diamond: "text-tier-diamond",
  master: "text-tier-master",
  grandmaster: "text-tier-grandmaster",
  challenger: "text-tier-challenger",
};

const decayText = {
  loss: "text-loss",
  warning: "text-warning",
  caution: "text-caution",
  ok: "text-muted-foreground",
};

/** "4d", "~4d" (estimated) or "?" (reading too old to mean anything). */
export function decayLabel(decay: DecayInfo): string {
  if (decay.isStale) return "?";
  return `${decay.isEstimate ? "~" : ""}${decay.days}d`;
}

export function decayTitle(decay: DecayInfo, queue: string, updatedAt?: string): string {
  const read = updatedAt ? ` Read from the client ${formatRelative(updatedAt)}.` : "";
  if (decay.isStale) {
    return `${queue} decay is unknown: the last reading is too old to count from.${read} Sign in to this account to refresh it.`;
  }
  const days = `${decay.days} day${decay.days === 1 ? "" : "s"}`;
  if (decay.isExact) return `${queue} starts decaying in ${days}, as reported by the client.${read}`;
  if (decay.isEstimate) return `About ${days} before ${queue.toLowerCase()} decays — estimated from the days gone by.${read}`;
  return `${days} before ${queue.toLowerCase()} decays.${read}`;
}

export function RankChip({ queue, tier, division, lp, wins, losses, hotStreak, decay, decayUpdatedAt, className, size = "md" }: RankChipProps) {
  const safeTier: RankTier = tier ?? "Unranked";
  const wr = winrate(wins, losses);
  const games = (wins ?? 0) + (losses ?? 0);
  const emblem = size === "md" ? 44 : 34;
  const showDecay = !!decay && (decay.isStale || (decay.days !== undefined && decay.days >= 0));
  const tone = decay?.isStale ? "ok" : decayTone(decay?.days ?? 99);
  return (
    <div className={cn("flex min-w-0 items-center gap-2.5", className)}>
      <img
        src={rankEmblemUrl[safeTier]}
        alt=""
        width={emblem}
        height={emblem}
        className={cn("shrink-0 object-contain drop-shadow-md", safeTier === "Unranked" && "opacity-50 grayscale")}
        loading="lazy"
      />
      <div className="min-w-0 leading-tight">
        <div className="flex items-center gap-1.5">
          <span className="eyebrow">{queue}</span>
          {hotStreak && (
            <span className="inline-flex items-center gap-0.5 rounded bg-warning/15 px-1 text-[10px] font-semibold text-warning" title="Hot streak">
              <Flame className="h-3 w-3" aria-hidden />
              Hot
            </span>
          )}
        </div>
        <div className={cn("whitespace-nowrap font-semibold tnum", size === "md" ? "text-sm" : "text-xs", tierText[tierToken(safeTier)])}>
          {formatRank(safeTier, division, lp)}
        </div>
        <div className="flex items-center gap-1 text-xs text-muted-foreground tnum">
          <span className="whitespace-nowrap">{games === 0 ? "No ranked games" : `${formatPercent(wr)} · ${wins}W ${losses}L`}</span>
          {showDecay && decay && (
            <span
              className={cn("inline-flex shrink-0 items-center gap-0.5 font-semibold", decayText[tone], decay.isStale && "opacity-70")}
              title={decayTitle(decay, queue, decayUpdatedAt)}
            >
              <span aria-hidden>·</span>
              <Hourglass className="h-3 w-3" aria-hidden />
              <span className="sr-only">Decay in</span>
              {decayLabel(decay)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
