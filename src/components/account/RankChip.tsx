import type { RankDivision, RankTier } from "@/types/account";
import { Flame, Hourglass } from "lucide-react";
import { formatRank, rankEmblemUrl, tierToken, winrate } from "@/lib/rank";
import { formatPercent } from "@/lib/format";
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
  /** Days until this queue decays (undefined = unknown / not applicable) */
  decayDays?: number;
  decayEstimate?: boolean;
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

export function RankChip({ queue, tier, division, lp, wins, losses, hotStreak, decayDays, decayEstimate, className, size = "md" }: RankChipProps) {
  const safeTier: RankTier = tier ?? "Unranked";
  const wr = winrate(wins, losses);
  const games = (wins ?? 0) + (losses ?? 0);
  const emblem = size === "md" ? 44 : 34;
  const showDecay = decayDays !== undefined && decayDays >= 0;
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
          {showDecay && (
            <span
              className={cn("inline-flex shrink-0 items-center gap-0.5 font-semibold", decayText[decayTone(decayDays)])}
              title={`${decayEstimate ? "About " : ""}${decayDays} day${decayDays === 1 ? "" : "s"} until this queue decays`}
            >
              <span aria-hidden>·</span>
              <Hourglass className="h-3 w-3" aria-hidden />
              <span className="sr-only">Decay in</span>
              {decayEstimate ? "~" : ""}
              {decayDays}d
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
