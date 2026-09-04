import type { MatchSummary } from "@/types/stats";
import { Crown, Eye, Flame, MonitorCog, Swords } from "lucide-react";
import { ChampionIcon } from "@/components/common/ChampionIcon";
import { LpChip } from "@/components/stats/LpChip";
import type { LpAttribution } from "@/lib/progress";
import { ROLE_LABEL, isMvp, performanceScore } from "@/lib/stats";
import { formatCompact, formatDuration, formatKdaRatio, formatPercent, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";

interface MatchListProps {
  matches: MatchSummary[];
  limit?: number;
  /** LP moved by each ranked game, keyed by match id (see attributeLp) */
  lp?: ReadonlyMap<string, LpAttribution>;
}

const MULTI: Record<number, string> = { 3: "Triple", 4: "Quadra", 5: "Penta" };

function Stat({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={cn("min-w-[52px] leading-tight", className)}>
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="text-sm font-medium tnum">{value}</div>
    </div>
  );
}

export function MatchList({ matches, limit = 20, lp }: MatchListProps) {
  const visible = matches.slice(0, limit);
  return (
    <ul className="space-y-1.5" aria-label="Recent matches">
      {visible.map((m) => {
        const mvp = isMvp(m);
        const score = performanceScore(m);
        const attribution = lp?.get(m.matchId);
        return (
          <li
            key={m.matchId}
            className={cn(
              "flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border/60 py-2 pl-3 pr-3",
              m.remake ? "border-l-4 border-l-muted-foreground/40 bg-elevated/40" : m.win ? "border-l-4 border-l-win bg-win/[0.06]" : "border-l-4 border-l-loss bg-loss/[0.06]",
            )}
          >
            <div className="flex w-[164px] shrink-0 items-center gap-2.5">
              <ChampionIcon championKey={m.championKey} name={m.champion} size={40} className={cn(!m.win && !m.remake && "grayscale-[35%]")} />
              <div className="min-w-0 leading-tight">
                <div className="truncate text-sm font-semibold">{m.champion}</div>
                <div className="text-[11px] text-muted-foreground">
                  {m.role !== "UNKNOWN" ? `${ROLE_LABEL[m.role]} · ` : ""}
                  {m.queueLabel}
                </div>
              </div>
            </div>

            <div className="w-[64px] shrink-0 leading-tight">
              <div className={cn("text-xs font-semibold uppercase tracking-wide", m.remake ? "text-muted-foreground" : m.win ? "text-win" : "text-loss")}>
                {m.remake ? "Remake" : m.win ? "Victory" : "Defeat"}
              </div>
              <div className="text-[11px] text-muted-foreground tnum">{formatDuration(m.duration)}</div>
            </div>

            <div className="w-[118px] shrink-0 leading-tight">
              <div className="text-sm font-semibold tnum">
                {m.kills} <span className="text-muted-foreground">/</span> <span className="text-loss">{m.deaths}</span> <span className="text-muted-foreground">/</span> {m.assists}
              </div>
              <div className="text-[11px] text-muted-foreground tnum">
                {formatKdaRatio(m.kills, m.deaths, m.assists)} KDA · {formatPercent(m.killParticipation * 100)} KP
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <Stat label="CS" value={`${m.cs} (${m.csPerMin.toFixed(1)})`} />
              <Stat label="Damage" value={`${formatCompact(m.damage)} · ${formatPercent(m.damageShare * 100)}`} />
              <Stat label="Vision" value={`${m.visionScore}`} />
              <Stat label="Gold" value={formatCompact(m.gold)} />
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              {attribution && <LpChip attribution={attribution} />}
              {m.largestMultiKill >= 3 && (
                <span className="inline-flex items-center gap-1 rounded bg-loss/15 px-1.5 py-0.5 text-[10px] font-semibold text-loss" title="Biggest multi-kill">
                  <Swords className="h-3 w-3" />
                  {MULTI[m.largestMultiKill] ?? `${m.largestMultiKill}x`}
                </span>
              )}
              {m.firstBlood && (
                <span className="inline-flex items-center gap-1 rounded bg-warning/15 px-1.5 py-0.5 text-[10px] font-semibold text-warning" title="First blood">
                  <Flame className="h-3 w-3" />
                  FB
                </span>
              )}
              {mvp && (
                <span className="inline-flex items-center gap-1 rounded bg-brass/15 px-1.5 py-0.5 text-[10px] font-semibold text-brass" title={`Performance ${score.toFixed(1)} / 10`}>
                  <Crown className="h-3 w-3" />
                  MVP
                </span>
              )}
              {!mvp && (
                <span className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground tnum" title="Performance score (KDA, kill participation, damage share, farming, result)">
                  <Eye className="h-3 w-3" />
                  {score.toFixed(1)}
                </span>
              )}
              {m.source === "lcu" && (
                <span className="inline-flex items-center gap-1 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary" title="Captured from the League client (custom games included)">
                  <MonitorCog className="h-3 w-3" />
                  Client
                </span>
              )}
              <span className="w-[64px] text-right text-[11px] text-muted-foreground">{formatRelative(m.endedAt || m.createdAt)}</span>
            </div>
          </li>
        );
      })}
      {matches.length > limit && <li className="px-1 pt-1 text-xs text-muted-foreground">{matches.length - limit} older matches are kept in the cache.</li>}
    </ul>
  );
}
