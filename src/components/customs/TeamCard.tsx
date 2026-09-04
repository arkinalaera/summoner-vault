import { ArrowLeftRight, Pin, PinOff, TriangleAlert } from "lucide-react";
import type { CustomPlayer } from "@/types/customs";
import type { BalancedTeam, TeamId } from "@/lib/team-balancer";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { roleLabel } from "@/lib/customs";
import { formatRank, rankEmblemUrl, shortRank, tierToken } from "@/lib/rank";
import { cn } from "@/lib/utils";

const TEAM_STYLE: Record<TeamId, { label: string; accent: string; ring: string }> = {
  100: { label: "Blue", accent: "text-info", ring: "border-info/30" },
  200: { label: "Red", accent: "text-loss", ring: "border-loss/30" },
};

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

interface TeamCardProps {
  team: BalancedTeam<CustomPlayer>;
  /** Player currently waiting for a partner to swap with, if any. */
  swapCandidate: string | null;
  onSwapClick: (playerId: string) => void;
  onToggleLock: (playerId: string) => void;
}

export function TeamCard({ team, swapCandidate, onSwapClick, onToggleLock }: TeamCardProps) {
  const style = TEAM_STYLE[team.teamId];

  return (
    <div className={cn("rounded-xl border bg-card/60 p-3", style.ring)}>
      <div className="flex items-baseline justify-between px-1 pb-2">
        <span className={cn("font-display text-sm font-semibold tracking-tight", style.accent)}>{style.label} side</span>
        <span className="text-sm font-semibold tnum">
          {team.total}
          {team.autofills > 0 && <span className="ml-2 text-[11px] font-normal text-warning">{team.autofills} autofill{team.autofills === 1 ? "" : "s"}</span>}
        </span>
      </div>

      <ul className="space-y-1">
        {team.slots.map((slot) => {
          const player = slot.player;
          const selected = swapCandidate === player.id;
          const hasRank = !!player.rankTier && player.rankTier !== "Unranked";
          return (
            <li
              key={player.id}
              className={cn(
                "flex items-center gap-2 rounded-lg border px-2 py-1.5 transition-colors",
                selected ? "border-primary/50 bg-primary/10" : "border-transparent bg-background/40",
              )}
            >
              <span className="w-9 shrink-0 text-[10px] font-semibold tracking-wide text-muted-foreground">{roleLabel(slot.role)}</span>

              {hasRank ? (
                <img src={rankEmblemUrl[player.rankTier!]} alt="" width={20} height={20} className="shrink-0 object-contain" loading="lazy" />
              ) : (
                <span className="h-5 w-5 shrink-0" aria-hidden />
              )}

              <span className="min-w-0 flex-1 truncate text-sm" title={player.riotId || player.name}>
                {player.name || player.riotId || "Unnamed"}
              </span>

              {hasRank && (
                <span
                  className={cn("shrink-0 text-[11px] font-semibold tnum", tierText[tierToken(player.rankTier)])}
                  title={formatRank(player.rankTier, player.rankDivision, player.leaguePoints)}
                >
                  {shortRank(player.rankTier, player.rankDivision)}
                </span>
              )}

              {slot.autofilled && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-warning" />
                  </TooltipTrigger>
                  <TooltipContent>Autofilled — this is not one of their roles</TooltipContent>
                </Tooltip>
              )}

              <span className="w-5 shrink-0 text-right text-sm font-semibold tnum">{player.rating}</span>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className={cn("h-7 w-7 shrink-0", player.lockedTeam ? "text-primary" : "text-muted-foreground/60")}
                    onClick={() => onToggleLock(player.id)}
                    aria-label={player.lockedTeam ? `Unpin ${player.name}` : `Pin ${player.name} to this side`}
                  >
                    {player.lockedTeam ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{player.lockedTeam ? "Pinned — regenerating keeps them here" : "Pin to this side"}</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className={cn("h-7 w-7 shrink-0", selected ? "text-primary" : "text-muted-foreground/60")}
                    onClick={() => onSwapClick(player.id)}
                    aria-label={`Swap ${player.name}`}
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{selected ? "Now pick someone on the other side" : "Swap with a player from the other side"}</TooltipContent>
              </Tooltip>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
