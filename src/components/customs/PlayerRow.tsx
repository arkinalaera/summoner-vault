import { AlertCircle, Loader2, Search, Trash2 } from "lucide-react";
import type { CustomPlayer } from "@/types/customs";
import type { Role } from "@/types/stats";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { RolePicker } from "@/components/customs/RolePicker";
import { MAX_RATING, MIN_RATING, clampRating, parseRiotId } from "@/lib/customs";
import { formatRank, rankEmblemUrl, tierToken } from "@/lib/rank";
import { cn } from "@/lib/utils";

const RATINGS = Array.from({ length: MAX_RATING - MIN_RATING + 1 }, (_, i) => MIN_RATING + i);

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

interface PlayerRowProps {
  player: CustomPlayer;
  index: number;
  looking: boolean;
  onChange: (patch: Partial<CustomPlayer>) => void;
  onLookUp: () => void;
  onRemove: () => void;
}

export function PlayerRow({ player, index, looking, onChange, onLookUp, onRemove }: PlayerRowProps) {
  const canLookUp = !!parseRiotId(player.riotId);
  const hasRank = !!player.rankTier && player.rankTier !== "Unranked";

  return (
    <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-background/40 p-2.5">
      <span className="w-5 text-center text-xs text-muted-foreground tnum">{index + 1}</span>

      <div className="min-w-0 space-y-1.5">
        <div className="flex items-center gap-2">
          <Input
            value={player.name}
            onChange={(e) => onChange({ name: e.target.value })}
            placeholder="Nickname"
            className="h-8 w-28 shrink-0 text-xs"
            aria-label={`Player ${index + 1} nickname`}
          />
          <Input
            value={player.riotId ?? ""}
            onChange={(e) => onChange({ riotId: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter" && canLookUp) onLookUp();
            }}
            placeholder="Name#TAG"
            className="h-8 min-w-0 flex-1 text-xs"
            aria-label={`Player ${index + 1} Riot ID`}
          />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0 text-muted-foreground"
                onClick={onLookUp}
                disabled={!canLookUp || looking}
                aria-label={`Look up player ${index + 1}`}
              >
                {looking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>Look up rank from the client or the Riot API</TooltipContent>
          </Tooltip>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <RolePicker value={player.roles} onChange={(roles: Role[]) => onChange({ roles })} />
          {hasRank && (
            <span className="inline-flex items-center gap-1">
              <img src={rankEmblemUrl[player.rankTier!]} alt="" width={18} height={18} className="object-contain" loading="lazy" />
              <span className={cn("text-[11px] font-semibold tnum", tierText[tierToken(player.rankTier)])}>
                {formatRank(player.rankTier, player.rankDivision, player.leaguePoints)}
              </span>
            </span>
          )}
          {player.lookupError && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex items-center gap-1 text-[11px] text-loss">
                  <AlertCircle className="h-3 w-3" aria-hidden />
                  Not found
                </span>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs">{player.lookupError}</TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <div>
              <Select
                value={String(player.rating)}
                onValueChange={(v) => onChange({ rating: clampRating(Number(v)), ratingSource: "manual" })}
              >
                <SelectTrigger className="h-8 w-[62px] text-xs tnum" aria-label={`Player ${index + 1} rating`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RATINGS.map((r) => (
                    <SelectItem key={r} value={String(r)} className="tnum">
                      {r}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </TooltipTrigger>
          <TooltipContent>
            {player.ratingSource === "rank" ? "Suggested from the rank — change it to take over" : "Your rating, 1 to 10"}
          </TooltipContent>
        </Tooltip>
        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" onClick={onRemove} aria-label={`Remove player ${index + 1}`}>
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
