import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import type { Account } from "@/types/account";
import type { RankTier } from "@/types/account";
import { BarChart3, CalendarDays, Crown, Hourglass, Milestone as MilestoneIcon, Trophy, UserRound } from "lucide-react";
import { PageHeader } from "@/components/common/PageHeader";
import { EmptyState } from "@/components/common/EmptyState";
import { StatTile } from "@/components/stats/StatTile";
import { Sparkline } from "@/components/stats/Sparkline";
import { RecordsGrid } from "@/components/stats/RecordsGrid";
import { MilestoneBadge } from "@/components/stats/RankProgress";
import { milestoneDetail, milestones, milestoneTitle, RANKED_QUEUE_LABEL, vaultToday, type Milestone } from "@/lib/progress";
import { RankChip } from "@/components/account/RankChip";
import { DecayPill } from "@/components/account/DecayPill";
import { TagBadge } from "@/components/account/TagBadge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { useAccounts } from "@/state/accounts-context";
import { vaultOverview } from "@/lib/overview";
import { sortAccounts, weeklyLp, worstDecay } from "@/lib/account-sort";
import { TIER_ORDER, rankEmblemUrl } from "@/lib/rank";
import { snapshotLp } from "@/lib/rank-history";
import { getCachedStats } from "@/lib/riot-api";
import { records, type RecordEntry } from "@/lib/stats";
import { formatPercent, formatRelative, formatSigned, pluralize } from "@/lib/format";
import { cn } from "@/lib/utils";

interface VaultRecord extends RecordEntry {
  account: Account;
}

interface VaultMilestone extends Milestone {
  account: Account;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MILESTONE_DAYS = 30;
const MILESTONE_LIMIT = 8;

/** Promotions, demotions and decay of every account over the last `days`, newest first. */
function vaultMilestones(accounts: Account[], days: number, now = Date.now()): VaultMilestone[] {
  const since = now - days * DAY_MS;
  // Each milestone's instant is parsed once and carried into the sort rather than being
  // re-parsed on both sides of every comparison.
  const dated: { milestone: VaultMilestone; t: number }[] = [];
  for (const account of accounts) {
    for (const queue of ["solo", "flex"] as const) {
      for (const m of milestones(queue === "solo" ? account.rankHistory : account.flexRankHistory, queue)) {
        const t = Date.parse(m.t);
        if (t >= since) dated.push({ milestone: { ...m, account }, t });
      }
    }
  }
  return dated.sort((a, b) => b.t - a.t).map((entry) => entry.milestone);
}

function vaultRecords(accounts: Account[]): { records: VaultRecord[]; covered: number } {
  const best = new Map<string, VaultRecord>();
  let covered = 0;
  for (const account of accounts) {
    const stats = getCachedStats(account.puuid);
    if (!stats || stats.matches.length === 0) continue;
    covered++;
    for (const r of records(stats.matches)) {
      const current = best.get(r.label);
      if (!current || compareRecord(r, current) > 0) best.set(r.label, { ...r, account });
    }
  }
  return { records: [...best.values()], covered };
}

/** Higher is better for every record; compare on the underlying numeric value. */
function compareRecord(a: RecordEntry, b: RecordEntry): number {
  const num = (r: RecordEntry) => {
    switch (r.label) {
      case "Best KDA":
        return (r.match.kills + r.match.assists) / Math.max(1, r.match.deaths) + (r.match.deaths === 0 ? 1000 : 0);
      case "Most kills":
        return r.match.kills;
      case "Most damage":
        return r.match.damage;
      case "Best farming":
        return r.match.csPerMin;
      case "Longest game":
        return r.match.duration;
      case "Biggest multi-kill":
        return r.match.largestMultiKill;
      default:
        return parseFloat(r.value) || 0;
    }
  };
  return num(a) - num(b);
}

export default function InsightsPage() {
  const { accounts, loaded } = useAccounts();
  const navigate = useNavigate();

  const overview = useMemo(() => vaultOverview(accounts), [accounts]);
  const ladder = useMemo(() => sortAccounts(accounts, "rank"), [accounts]);
  const tiers = useMemo(() => {
    const counts = new Map<RankTier, number>();
    for (const a of accounts) counts.set(a.rankTier, (counts.get(a.rankTier) ?? 0) + 1);
    return [...TIER_ORDER]
      .reverse()
      .map((tier) => ({ tier, count: counts.get(tier) ?? 0 }))
      .filter((t) => t.count > 0);
  }, [accounts]);
  const maxTier = Math.max(1, ...tiers.map((t) => t.count));
  const decayList = useMemo(
    () =>
      accounts
        .map((account) => ({ account, days: worstDecay(account) }))
        .filter((x): x is { account: Account; days: number } => x.days !== null && x.days <= 14)
        .sort((a, b) => a.days - b.days),
    [accounts],
  );
  const vault = useMemo(() => vaultRecords(accounts), [accounts]);
  const today = useMemo(() => vaultToday(accounts), [accounts]);
  const todayById = useMemo(() => new Map(today.played.map((d) => [d.account.id, d])), [today]);
  const feed = useMemo(() => vaultMilestones(accounts, MILESTONE_DAYS), [accounts]);

  const open = (id: string) => navigate("/", { state: { expand: id } });

  if (loaded && accounts.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="Insights" description="Your accounts side by side" />
        <div className="surface">
          <EmptyState icon={BarChart3} title="Nothing to compare yet" description="Insights fill up once your vault has accounts." action={<Button onClick={() => navigate("/")}>Go to accounts</Button>} />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Insights" description={`${pluralize(accounts.length, "account")} · a ladder of your own`} />

      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Today"
          icon={CalendarDays}
          value={today.games === 0 ? "—" : `${formatSigned(today.lp)} LP`}
          tone={today.games === 0 ? "default" : today.lp > 0 ? "win" : today.lp < 0 ? "loss" : "default"}
          hint={today.games === 0 ? "No ranked game yet today" : `${pluralize(today.games, "game")} · ${today.wins}W ${today.losses}L · ${pluralize(today.played.length, "account")}`}
        />
        <StatTile
          label="LP this week"
          value={overview.weeklyLp === null ? "—" : `${formatSigned(overview.weeklyLp)} LP`}
          tone={overview.weeklyLp === null ? "default" : overview.weeklyLp > 0 ? "win" : overview.weeklyLp < 0 ? "loss" : "default"}
          hint={overview.weeklyLp === null ? "Builds up as accounts sync" : `across ${pluralize(overview.weeklyLpAccounts, "tracked account")}`}
        />
        <StatTile label="Solo winrate" icon={Trophy} value={formatPercent(overview.avgWinrate)} hint={`${pluralize(overview.rankedGames, "ranked game")} this season`} />
        <StatTile
          label="Decaying soon"
          icon={Hourglass}
          value={overview.decayAlerts.length === 0 ? "None" : overview.decayAlerts.length}
          tone={overview.decayAlerts.length === 0 ? "win" : overview.decayAlerts[0].days <= 3 ? "loss" : "warning"}
          hint={overview.decayAlerts.length === 0 ? "Within the next 7 days" : `${overview.decayAlerts[0].account.summonerName} first`}
        />
      </div>

      {/* Ladder */}
      <section className="surface overflow-hidden">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <Crown className="h-4 w-4 text-brass" />
          <h2 className="font-display text-sm font-semibold">Ladder</h2>
          <span className="text-xs text-muted-foreground">Sorted by solo rank · click a row to open it</span>
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-10 text-center">#</TableHead>
                <TableHead>Account</TableHead>
                <TableHead>Solo / Duo</TableHead>
                <TableHead>Flex</TableHead>
                <TableHead>Today</TableHead>
                <TableHead>7 days</TableHead>
                <TableHead>Decay</TableHead>
                <TableHead className="text-right">Synced</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ladder.map((account, i) => {
                const delta = weeklyLp(account);
                const day = todayById.get(account.id);
                const spark = (account.rankHistory ?? []).slice(-24).map(snapshotLp).filter((v) => v >= 0);
                return (
                  <TableRow key={account.id} className="cursor-pointer" onClick={() => open(account.id)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && open(account.id)}>
                    <TableCell className="text-center font-display text-sm text-muted-foreground tnum">{i + 1}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-border bg-elevated">
                          {account.iconUrl ? <img src={account.iconUrl} alt="" className="h-full w-full object-cover" /> : <UserRound className="m-2 h-5 w-5 text-muted-foreground" />}
                        </div>
                        <div className="min-w-0 leading-tight">
                          <div className="truncate font-medium">{account.summonerName}</div>
                          <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                            {account.accountName && <span>{account.accountName} ·</span>}
                            <span>{account.region}</span>
                            {(account.tags ?? []).slice(0, 2).map((t) => (
                              <TagBadge key={t} tag={t} />
                            ))}
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <RankChip queue="Solo" tier={account.rankTier} division={account.rankDivision} lp={account.leaguePoints} wins={account.wins} losses={account.losses} hotStreak={account.hotStreak} size="sm" />
                    </TableCell>
                    <TableCell>
                      <RankChip queue="Flex" tier={account.flexRankTier} division={account.flexRankDivision} lp={account.flexLeaguePoints} wins={account.flexWins} losses={account.flexLosses} hotStreak={account.flexHotStreak} size="sm" />
                    </TableCell>
                    <TableCell>
                      {day ? (
                        <div className="whitespace-nowrap leading-tight">
                          <div className={cn("text-sm font-semibold tnum", day.lp > 0 ? "text-win" : day.lp < 0 ? "text-loss" : "")}>{formatSigned(day.lp)} LP</div>
                          <div className="text-[11px] text-muted-foreground tnum">
                            {day.wins}W {day.losses}L
                          </div>
                        </div>
                      ) : (
                        <span className="text-sm text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className={cn("w-[68px] text-sm font-semibold tnum", delta === null ? "text-muted-foreground" : delta > 0 ? "text-win" : delta < 0 ? "text-loss" : "")}>
                          {delta === null ? "—" : `${formatSigned(delta)} LP`}
                        </span>
                        <span className="text-primary">{spark.length >= 2 && <Sparkline values={spark} width={64} height={20} />}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <DecayPill account={account} />
                    </TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground">{formatRelative(account.lastSyncedAt)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </section>

      {/* Milestones across the vault */}
      <section className="surface p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <MilestoneIcon className="h-4 w-4 text-brass" />
          <h2 className="font-display text-sm font-semibold">Milestones</h2>
          <span className="text-xs text-muted-foreground">Promotions, demotions and decay across the vault · last {MILESTONE_DAYS} days</span>
        </div>
        {feed.length === 0 ? (
          <p className="text-sm text-muted-foreground">No promotion, demotion or decay in the last {MILESTONE_DAYS} days. They are read from the rank recorded at every sync.</p>
        ) : (
          <ul className="grid gap-x-6 gap-y-2 lg:grid-cols-2">
            {feed.slice(0, MILESTONE_LIMIT).map((m) => (
              <li key={`${m.account.id}-${m.queue}-${m.t}-${m.kind}`}>
                <button type="button" onClick={() => open(m.account.id)} className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-accent">
                  <MilestoneBadge kind={m.kind} />
                  <span className="min-w-0 flex-1 leading-tight">
                    <span className="block truncate font-medium">{milestoneTitle(m)}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {m.account.summonerName} · {RANKED_QUEUE_LABEL[m.queue]} · {milestoneDetail(m)}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">{formatRelative(m.t)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {feed.length > MILESTONE_LIMIT && <p className="mt-2 px-2 text-xs text-muted-foreground">{feed.length - MILESTONE_LIMIT} older in the accounts' Rank history tabs.</p>}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Tier distribution */}
        <section className="surface p-4">
          <h2 className="font-display text-sm font-semibold">Tier distribution</h2>
          <p className="mb-4 text-xs text-muted-foreground">Solo / Duo tier of each account</p>
          <ul className="space-y-2">
            {tiers.map(({ tier, count }) => (
              <li key={tier} className="grid grid-cols-[32px_96px_1fr_auto] items-center gap-2 text-sm">
                <img src={rankEmblemUrl[tier]} alt="" className={cn("h-7 w-7 object-contain", tier === "Unranked" && "opacity-50 grayscale")} />
                <span className="font-medium">{tier}</span>
                <div className="h-2 overflow-hidden rounded-full bg-elevated" aria-hidden>
                  <div className="h-full rounded-full bg-primary" style={{ width: `${(count / maxTier) * 100}%` }} />
                </div>
                <span className="text-xs text-muted-foreground tnum">{pluralize(count, "account")}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Decay watchlist */}
        <section className="surface p-4">
          <h2 className="font-display text-sm font-semibold">Decay watchlist</h2>
          <p className="mb-4 text-xs text-muted-foreground">Accounts that lose LP within two weeks. Decay data comes from the League client after a login.</p>
          {decayList.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing decays within 14 days.</p>
          ) : (
            <ul className="space-y-1.5">
              {decayList.map(({ account, days }) => (
                <li key={account.id}>
                  <button type="button" onClick={() => open(account.id)} className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-accent">
                    <span className="truncate font-medium">{account.summonerName}</span>
                    <span className={cn("shrink-0 text-xs font-semibold tnum", days <= 3 ? "text-loss" : days <= 7 ? "text-warning" : "text-caution")}>
                      {days} day{days === 1 ? "" : "s"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Records across the vault */}
      <section className="surface p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Crown className="h-4 w-4 text-brass" />
          <h2 className="font-display text-sm font-semibold">Vault records</h2>
          <span className="text-xs text-muted-foreground">
            {vault.covered === 0 ? "Open an account's statistics to include it" : `From ${pluralize(vault.covered, "account")} with loaded statistics`}
          </span>
        </div>
        {vault.records.length === 0 ? (
          <p className="text-sm text-muted-foreground">No match data loaded yet. Expand an account on the Accounts page to fetch its recent games.</p>
        ) : (
          <RecordsGrid records={vault.records} subtitle={(r) => `${(r as VaultRecord).account.summonerName} · ${r.match.champion}`} />
        )}
      </section>
    </div>
  );
}
