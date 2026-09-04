import { ChevronsDown, ChevronsUp, Hourglass, Milestone as MilestoneIcon, Target } from "lucide-react";
import { StatTile } from "@/components/stats/StatTile";
import { milestoneDetail, milestoneTitle, nextRankLabel, type ClimbProjection, type CurrentRank, type LpEconomics, type Milestone } from "@/lib/progress";
import { formatPercent, formatRelative, pluralize } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Companions of the LP chart for one queue: what a win and a loss are worth, how far the
 * next rank is, and the promotions / demotions / decay read from the history.
 */

interface ProgressTilesProps {
  rank: CurrentRank;
  economics: LpEconomics;
  projection: ClimbProjection;
  /** season winrate, 0–100 */
  winrate: number | null;
  className?: string;
}

function ProjectionTile({ rank, projection, winrate }: Pick<ProgressTilesProps, "rank" | "projection" | "winrate">) {
  const lpNeeded = Math.max(1, 100 - Math.max(0, rank.lp));
  switch (projection.status) {
    case "ok":
      return (
        <StatTile
          size="sm"
          label="Next rank"
          icon={Target}
          tone="brass"
          value={`${projection.lpNeeded} LP`}
          hint={`to ${projection.target} · ${pluralize(projection.winsInARow, "straight win")}, or ≈${pluralize(projection.gamesAtWinrate, "game")} at ${formatPercent(winrate)}`}
        />
      );
    case "not-climbing":
      return <StatTile size="sm" label="Next rank" icon={Target} value={`${lpNeeded} LP`} hint={`to ${nextRankLabel(rank.tier, rank.division)} · not climbing at ${formatPercent(winrate)} with these gains`} />;
    case "sample":
      return <StatTile size="sm" label="Next rank" icon={Target} value={`${lpNeeded} LP`} hint={`to ${nextRankLabel(rank.tier, rank.division)} · projection needs 3 wins and 3 losses with known LP`} />;
    case "apex":
      return <StatTile size="sm" label="Next rank" icon={Target} value="Apex" hint="Master and above use dynamic cutoffs" />;
    default:
      return <StatTile size="sm" label="Next rank" icon={Target} value="—" hint="Play the placement games first" />;
  }
}

export function ProgressTiles({ rank, economics, projection, winrate, className }: ProgressTilesProps) {
  return (
    <div className={cn("grid gap-2 sm:grid-cols-3", className)}>
      <StatTile
        size="sm"
        label="Per win"
        tone={economics.avgWin !== null ? "win" : "default"}
        value={economics.avgWin !== null ? `+${economics.avgWin}` : "—"}
        hint={economics.wins > 0 ? `over ${pluralize(economics.wins, "win")} with known LP` : "No win with known LP yet"}
      />
      <StatTile
        size="sm"
        label="Per loss"
        tone={economics.avgLoss !== null ? "loss" : "default"}
        value={economics.avgLoss !== null ? `−${economics.avgLoss}` : "—"}
        hint={economics.losses > 0 ? `over ${pluralize(economics.losses, "loss", "losses")} with known LP` : "No loss with known LP yet"}
      />
      <ProjectionTile rank={rank} projection={projection} winrate={winrate} />
    </div>
  );
}

const MILESTONE_LIMIT = 8;

export function MilestoneBadge({ kind, className }: { kind: Milestone["kind"]; className?: string }) {
  const Icon = kind === "promoted" ? ChevronsUp : kind === "demoted" ? ChevronsDown : Hourglass;
  const tone = kind === "promoted" ? "bg-brass/15 text-brass" : kind === "demoted" ? "bg-elevated text-muted-foreground" : "bg-warning/15 text-warning";
  return (
    <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-md", tone, className)} aria-hidden>
      <Icon className="h-4 w-4" />
    </span>
  );
}

interface MilestoneListProps {
  milestones: Milestone[];
  className?: string;
}

/** The queue's promotions, demotions and decay, newest first. */
export function MilestoneList({ milestones, className }: MilestoneListProps) {
  const recent = [...milestones].reverse().slice(0, MILESTONE_LIMIT);
  return (
    <div className={cn("surface-muted p-3", className)}>
      <div className="mb-2 flex items-center gap-2">
        <MilestoneIcon className="h-4 w-4 text-brass" />
        <h4 className="text-sm font-semibold">Milestones</h4>
        <span className="text-xs text-muted-foreground">{milestones.length === 0 ? "Promotions, demotions and decay read from the history" : pluralize(milestones.length, "event")}</span>
      </div>
      {recent.length === 0 ? (
        <p className="text-xs text-muted-foreground">No promotion, demotion or decay recorded yet.</p>
      ) : (
        <ul className="grid gap-x-6 gap-y-2 lg:grid-cols-2">
          {recent.map((m) => (
            <li key={`${m.queue}-${m.t}-${m.kind}`} className="flex items-center gap-3 text-sm">
              <MilestoneBadge kind={m.kind} />
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate font-medium">{milestoneTitle(m)}</span>
                <span className="block truncate text-[11px] text-muted-foreground">{milestoneDetail(m)}</span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">{formatRelative(m.t)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
