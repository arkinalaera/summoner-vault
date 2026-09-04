import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { Account } from "@/types/account";
import type { StatsState } from "@/state/accounts-context";
import { Crown, Flame, Loader2, MonitorCog, RefreshCw, Snowflake, Star, StickyNote, Users } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { ErrorState } from "@/components/common/ErrorState";
import { EmptyState } from "@/components/common/EmptyState";
import { ChampionIcon } from "@/components/common/ChampionIcon";
import { StatTile } from "@/components/stats/StatTile";
import { FormDots } from "@/components/stats/FormDots";
import { ChampionTable } from "@/components/stats/ChampionTable";
import { MatchList } from "@/components/stats/MatchList";
import { RecordsGrid } from "@/components/stats/RecordsGrid";
import { RoleBars } from "@/components/stats/RoleBars";
import { TagBadge } from "@/components/account/TagBadge";
import { MilestoneList, ProgressTiles } from "@/components/stats/RankProgress";
import { attributeLp, climbProjection, lpEconomics, milestones, type CurrentRank, type LpAttribution } from "@/lib/progress";
import { winrate } from "@/lib/rank";
import {
  championBreakdown,
  currentStreak,
  frequentTeammates,
  longestWinStreak,
  recentForm,
  records,
  roleBreakdown,
  scopeMatches,
  summarize,
  type QueueScope,
} from "@/lib/stats";
import { formatCompact, formatPercent, formatRelative, formatSigned, pluralize } from "@/lib/format";
import { useLocalStorage } from "@/hooks/use-local-storage";
import { cn } from "@/lib/utils";

interface AccountDetailsProps {
  account: Account;
  state: StatsState;
  onRefresh: () => void;
  /** Load recent games from the League client (custom games included); undefined when unavailable */
  onLoadFromClient?: () => void;
  onSaveNotes: (notes: string, tags: string[]) => Promise<void>;
}

// recharts is only needed for the rank history tab — keep it out of the startup bundle
const LpChart = lazy(() => import("@/components/stats/LpChart").then((m) => ({ default: m.LpChart })));

const TAB_CLASS =
  "rounded-none border-b-2 border-transparent bg-transparent px-3 py-2 text-sm text-muted-foreground shadow-none data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none";

function LoadingBlock({ progress }: { progress?: { done: number; total: number } }) {
  return (
    <div className="space-y-4 p-4" aria-busy>
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin text-primary" />
        {progress ? `Loading matches ${progress.done}/${progress.total}…` : "Loading statistics…"}
      </div>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-[74px] rounded-xl" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-40 rounded-xl" />
        <Skeleton className="h-40 rounded-xl" />
      </div>
    </div>
  );
}

export function AccountDetails({ account, state, onRefresh, onLoadFromClient, onSaveNotes }: AccountDetailsProps) {
  const [scope, setScope] = useLocalStorage<QueueScope>("sv_stats_scope", "all");
  const [queue, setQueue] = useState<"Solo" | "Flex">("Solo");
  const [tab, setTab] = useState("overview");

  const data = state.data;
  const matches = useMemo(() => (data ? scopeMatches(data.matches, scope) : []), [data, scope]);

  const derived = useMemo(() => {
    if (!data) return null;
    return {
      summary: summarize(matches),
      streak: currentStreak(matches),
      bestStreak: longestWinStreak(matches),
      form: recentForm(matches, 10),
      champions: championBreakdown(matches),
      roles: roleBreakdown(matches),
      records: records(matches),
      duos: frequentTeammates(matches, 2),
    };
  }, [data, matches]);

  // LP moved by each ranked game, read from the rank snapshots taken around it
  const lpByMatch = useMemo(() => {
    const map = new Map<string, LpAttribution>();
    if (!data) return map;
    for (const [id, a] of attributeLp(account.rankHistory, data.matches, "solo")) map.set(id, a);
    for (const [id, a] of attributeLp(account.flexRankHistory, data.matches, "flex")) map.set(id, a);
    return map;
  }, [data, account.rankHistory, account.flexRankHistory]);

  const rangeLp = useMemo(() => {
    const inRange = new Set(matches.map((m) => m.matchId));
    return lpEconomics([...lpByMatch.values()].filter((a) => inRange.has(a.matchId)));
  }, [lpByMatch, matches]);

  const queueKey = queue === "Solo" ? "solo" : "flex";
  const history = queue === "Solo" ? account.rankHistory : account.flexRankHistory;
  const progress = useMemo(() => {
    const eco = lpEconomics([...lpByMatch.values()].filter((a) => a.queue === queueKey));
    const rank: CurrentRank =
      queueKey === "solo"
        ? { tier: account.rankTier, division: account.rankDivision, lp: account.leaguePoints ?? 0 }
        : { tier: account.flexRankTier ?? "Unranked", division: account.flexRankDivision, lp: account.flexLeaguePoints ?? 0 };
    const wr = queueKey === "solo" ? winrate(account.wins, account.losses) : winrate(account.flexWins, account.flexLosses);
    return { eco, rank, winrate: wr, projection: climbProjection(rank, eco, wr), milestones: milestones(history, queueKey) };
  }, [
    lpByMatch,
    queueKey,
    history,
    account.rankTier,
    account.rankDivision,
    account.leaguePoints,
    account.wins,
    account.losses,
    account.flexRankTier,
    account.flexRankDivision,
    account.flexLeaguePoints,
    account.flexWins,
    account.flexLosses,
  ]);

  const refreshing = state.status === "refreshing";
  const isLoading = state.status === "loading" && !data;

  return (
    <div className="bg-background/40">
      <Tabs value={tab} onValueChange={setTab}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-2">
          <TabsList className="h-auto gap-1 bg-transparent p-0">
            <TabsTrigger value="overview" className={TAB_CLASS}>
              Overview
            </TabsTrigger>
            <TabsTrigger value="champions" className={TAB_CLASS}>
              Champions
            </TabsTrigger>
            <TabsTrigger value="matches" className={TAB_CLASS}>
              Matches
            </TabsTrigger>
            <TabsTrigger value="history" className={TAB_CLASS}>
              Rank history
            </TabsTrigger>
            <TabsTrigger value="notes" className={TAB_CLASS}>
              Notes
            </TabsTrigger>
          </TabsList>

          <div className="flex items-center gap-2 py-1.5 pr-1 text-xs text-muted-foreground">
            {tab !== "history" && tab !== "notes" && (
              <ToggleGroup type="single" value={scope} onValueChange={(v) => v && setScope(v as QueueScope)} size="sm" className="rounded-md border border-border p-0.5">
                <ToggleGroupItem value="all" className="h-6 px-2 text-xs data-[state=on]:bg-elevated">
                  All queues
                </ToggleGroupItem>
                <ToggleGroupItem value="ranked" className="h-6 px-2 text-xs data-[state=on]:bg-elevated">
                  Ranked
                </ToggleGroupItem>
              </ToggleGroup>
            )}
            {data && tab !== "history" && tab !== "notes" && (
              <>
                <span className="hidden sm:inline">
                  {data.partial ? "Partial · " : ""}
                  {state.source === "lcu" ? "From client · " : ""}Updated {formatRelative(data.fetchedAt)}
                </span>
                <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs" onClick={onRefresh} disabled={refreshing || state.status === "loading"}>
                  <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
                  {refreshing ? (state.progress ? `${state.progress.done}/${state.progress.total}` : "Refreshing") : "Refresh"}
                </Button>
              </>
            )}
            {onLoadFromClient && tab !== "history" && tab !== "notes" && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 gap-1.5 px-2 text-xs"
                onClick={onLoadFromClient}
                disabled={refreshing || state.status === "loading"}
                title="Load the last 20 games from the League client — no API key needed, custom games included"
              >
                <MonitorCog className="h-3.5 w-3.5" />
                From client
              </Button>
            )}
          </div>
        </div>

        {/* ---------------------------------------------------------- overview */}
        <TabsContent value="overview" className="mt-0">
          {isLoading ? (
            <LoadingBlock progress={state.progress} />
          ) : state.status === "error" && !data ? (
            <div className="p-4">
              <ErrorState title="Statistics unavailable" description={state.error} onRetry={onRefresh} settingsLink={/API key/i.test(state.error ?? "")} />
            </div>
          ) : !derived || !data ? null : derived.summary.games === 0 ? (
            <EmptyState compact icon={Snowflake} title={scope === "ranked" ? "No ranked games recently" : "No recent games"} description={scope === "ranked" ? "Switch to all queues or play a ranked game." : "This account has not played recently."} />
          ) : (
            <div className="space-y-4 p-4">
              {state.error && data && <ErrorState title="Could not refresh" description={state.error} onRetry={onRefresh} />}
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <StatTile
                  label={`Winrate · ${derived.summary.games} games`}
                  value={formatPercent(derived.summary.winrate)}
                  hint={`${derived.summary.wins}W ${derived.summary.losses}L`}
                  tone={derived.summary.winrate !== null && derived.summary.winrate >= 55 ? "win" : derived.summary.winrate !== null && derived.summary.winrate < 45 ? "loss" : "default"}
                />
                <StatTile
                  label="KDA"
                  value={derived.summary.kda.toFixed(2)}
                  hint={`${derived.summary.avgKills.toFixed(1)} / ${derived.summary.avgDeaths.toFixed(1)} / ${derived.summary.avgAssists.toFixed(1)}`}
                  tone={derived.summary.kda >= 4 ? "brass" : "default"}
                />
                <StatTile label="CS / min" value={derived.summary.avgCsPerMin.toFixed(1)} hint={`${formatCompact(derived.summary.avgDamage)} dmg per game`} />
                <StatTile label="Kill participation" value={formatPercent(derived.summary.avgKillParticipation * 100)} hint={`${derived.summary.avgVision.toFixed(0)} vision per game`} />
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <section className="surface-muted p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h4 className="text-sm font-semibold">Recent form</h4>
                    {derived.streak.kind !== "none" && derived.streak.length >= 2 && (
                      <span className={cn("inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold", derived.streak.kind === "win" ? "bg-win/15 text-win" : "bg-loss/15 text-loss")}>
                        {derived.streak.kind === "win" ? <Flame className="h-3.5 w-3.5" /> : <Snowflake className="h-3.5 w-3.5" />}
                        {derived.streak.length} {derived.streak.kind} streak
                      </span>
                    )}
                  </div>
                  <FormDots results={derived.form} />
                  <p className="mt-2 text-xs text-muted-foreground">
                    Longest win streak in range: <span className="font-medium text-foreground">{derived.bestStreak}</span>
                    {account.lastPlayedAt && <> · Last game {formatRelative(account.lastPlayedAt)}</>}
                  </p>
                  {rangeLp.games > 0 && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Ranked LP in range: <span className={cn("font-medium", rangeLp.net > 0 ? "text-win" : rangeLp.net < 0 ? "text-loss" : "text-foreground")}>{formatSigned(rangeLp.net)}</span> over{" "}
                      {pluralize(rangeLp.games, "game")} with known LP
                    </p>
                  )}
                </section>

                <section className="surface-muted p-4">
                  <h4 className="mb-3 text-sm font-semibold">Roles</h4>
                  <RoleBars roles={derived.roles} />
                </section>
              </div>

              {derived.records.length > 0 && (
                <section className="surface-muted p-4">
                  <div className="mb-3 flex items-center gap-2">
                    <Crown className="h-4 w-4 text-brass" />
                    <h4 className="text-sm font-semibold">Highlights</h4>
                    <span className="text-xs text-muted-foreground">Best of the last {derived.summary.games} games</span>
                  </div>
                  <RecordsGrid records={derived.records} />
                </section>
              )}

              <div className="grid gap-4 lg:grid-cols-2">
                <section className="surface-muted p-4">
                  <div className="mb-3 flex items-center gap-2">
                    <Star className="h-4 w-4 text-brass" />
                    <h4 className="text-sm font-semibold">Mastery</h4>
                  </div>
                  {data.mastery.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No mastery data.</p>
                  ) : (
                    <ul className="space-y-2">
                      {data.mastery.slice(0, 5).map((m, i) => (
                        <li key={m.championId} className="flex items-center gap-3 text-sm">
                          <span className="w-4 text-xs text-muted-foreground tnum">{i + 1}</span>
                          <ChampionIcon championKey={m.championKey} name={m.championName} size={30} />
                          <span className="flex-1 truncate font-medium">{m.championName}</span>
                          <span className="text-xs text-muted-foreground tnum">
                            Lv {m.championLevel} · {formatCompact(m.championPoints)} pts
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="surface-muted p-4">
                  <div className="mb-3 flex items-center gap-2">
                    <Users className="h-4 w-4 text-primary" />
                    <h4 className="text-sm font-semibold">Frequent teammates</h4>
                  </div>
                  {derived.duos.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Nobody appeared twice on this account's team in range.</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {derived.duos.slice(0, 6).map((d) => (
                        <li key={d.name} className="flex items-center justify-between gap-3 text-sm">
                          <span className="truncate font-medium">{d.name}</span>
                          <span className="shrink-0 text-xs text-muted-foreground tnum">
                            {d.games} games · <span className={d.winrate >= 50 ? "text-win" : "text-loss"}>{formatPercent(d.winrate)}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </div>
          )}
        </TabsContent>

        {/* ---------------------------------------------------------- champions */}
        <TabsContent value="champions" className="mt-0 p-4">
          {isLoading ? (
            <LoadingBlock progress={state.progress} />
          ) : !derived || derived.champions.length === 0 ? (
            <EmptyState compact icon={Snowflake} title="No games in range" description="Champion statistics appear once recent matches are loaded." />
          ) : (
            <ChampionTable rows={derived.champions} />
          )}
        </TabsContent>

        {/* ---------------------------------------------------------- matches */}
        <TabsContent value="matches" className="mt-0 p-4">
          {isLoading ? (
            <LoadingBlock progress={state.progress} />
          ) : matches.length === 0 ? (
            <EmptyState compact icon={Snowflake} title="No matches in range" description={scope === "ranked" ? "Switch to all queues to see normals and ARAMs." : "This account has not played recently."} />
          ) : (
            <MatchList matches={matches} lp={lpByMatch} />
          )}
        </TabsContent>

        {/* ---------------------------------------------------------- history */}
        <TabsContent value="history" className="mt-0 p-4">
          <div className="mb-3 flex items-center justify-between">
            <ToggleGroup type="single" value={queue} onValueChange={(v) => v && setQueue(v as "Solo" | "Flex")} size="sm" className="rounded-md border border-border p-0.5">
              <ToggleGroupItem value="Solo" className="h-6 px-2 text-xs data-[state=on]:bg-elevated">
                Solo / Duo
              </ToggleGroupItem>
              <ToggleGroupItem value="Flex" className="h-6 px-2 text-xs data-[state=on]:bg-elevated">
                Flex
              </ToggleGroupItem>
            </ToggleGroup>
            <span className="text-xs text-muted-foreground">Recorded on every sync</span>
          </div>
          {(history?.length ?? 0) >= 2 && <ProgressTiles className="mb-4" rank={progress.rank} economics={progress.eco} projection={progress.projection} winrate={progress.winrate} />}
          <Suspense fallback={<Skeleton className="h-[240px] rounded-xl" />}>
            <LpChart history={history ?? []} queue={queue} markers={progress.milestones} />
          </Suspense>
          {(history?.length ?? 0) >= 2 && <MilestoneList className="mt-4" milestones={progress.milestones} />}
        </TabsContent>

        {/* ---------------------------------------------------------- notes */}
        <TabsContent value="notes" className="mt-0 p-4">
          <NotesEditor account={account} onSave={onSaveNotes} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function NotesEditor({ account, onSave }: { account: Account; onSave: (notes: string, tags: string[]) => Promise<void> }) {
  const [notes, setNotes] = useState(account.notes ?? "");
  const [tags, setTags] = useState<string[]>(account.tags ?? []);
  const [tagInput, setTagInput] = useState("");
  const [saved, setSaved] = useState<"idle" | "saving" | "saved">("idle");

  useEffect(() => {
    setNotes(account.notes ?? "");
    setTags(account.tags ?? []);
  }, [account.id, account.notes, account.tags]);

  const dirty = notes !== (account.notes ?? "") || tags.join(" ") !== (account.tags ?? []).join(" ");

  const save = async () => {
    if (!dirty) return;
    setSaved("saving");
    await onSave(notes.trim(), tags);
    setSaved("saved");
    setTimeout(() => setSaved("idle"), 1500);
  };

  const addTag = (raw: string) => {
    const tag = raw.trim().slice(0, 20);
    if (!tag || tags.some((t) => t.toLowerCase() === tag.toLowerCase())) {
      setTagInput("");
      return;
    }
    setTags((t) => [...t, tag]);
    setTagInput("");
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <StickyNote className="h-4 w-4 text-muted-foreground" />
          <h4 className="text-sm font-semibold">Notes</h4>
          <span className="ml-auto text-xs text-muted-foreground">{saved === "saving" ? "Saving…" : saved === "saved" ? "Saved" : dirty ? "Unsaved changes" : ""}</span>
        </div>
        <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={save} rows={6} placeholder="Email, security questions, who shares this account, champion pool…" />
      </div>
      <div className="space-y-2">
        <h4 className="text-sm font-semibold">Tags</h4>
        <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border border-input bg-background px-2 py-1.5">
          {tags.map((tag) => (
            <TagBadge key={tag} tag={tag} onRemove={() => setTags((t) => t.filter((x) => x !== tag))} />
          ))}
          <input
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === ",") {
                e.preventDefault();
                addTag(tagInput);
              }
            }}
            onBlur={() => addTag(tagInput)}
            placeholder={tags.length === 0 ? "Add tag…" : ""}
            className="min-w-[80px] flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            aria-label="Add tag"
          />
        </div>
        <Button size="sm" onClick={save} disabled={!dirty || saved === "saving"}>
          Save
        </Button>
      </div>
    </div>
  );
}
