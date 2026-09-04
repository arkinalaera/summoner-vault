import type { Account, RankDivision, RankSnapshot, RankTier } from "@/types/account";
import type { MatchSummary } from "@/types/stats";
import { DIVISION_ORDER, TIER_ORDER, isApexTier, ladderScore, tierIndex } from "@/lib/rank";
import { lpDelta, snapshotLp } from "@/lib/rank-history";
import { formatSigned, pluralize } from "@/lib/format";

/**
 * Ranked progression derived from what the vault already records: the rank snapshots taken
 * at every sync and the cached match summaries. Nothing here is stored — LP per game,
 * milestones, the climb projection and the "today" figures are all recomputed from those
 * two sources. Pure, so it is unit-tested without React or Electron.
 */

export type RankedQueue = "solo" | "flex";

export const RANKED_QUEUE_IDS: Record<RankedQueue, number> = { solo: 420, flex: 440 };
export const RANKED_QUEUE_LABEL: Record<RankedQueue, string> = { solo: "Solo/Duo", flex: "Flex" };

/** league-v4 can trail the end of a game by a couple of minutes: a snapshot taken right after a game may not include it yet. */
const API_LAG_MS = 5 * 60_000;
/** Clock drift between the client's end-of-game stamp and the app's own snapshot time. */
const CLOCK_SLACK_MS = 2 * 60_000;

// ---------------------------------------------------------------- snapshots

function snapshotTime(s: RankSnapshot): number {
  return Date.parse(s.t);
}

/** A snapshot with its instant and LP value computed once. */
interface TimedSnapshot {
  s: RankSnapshot;
  t: number;
  lp: number;
}

/**
 * Derived from one history array and keyed by it. A rank history is replaced (new array)
 * whenever a snapshot is recorded, so an entry is only ever reused for the exact list it
 * was built from, and it disappears with that list. Callers must treat the result as
 * read-only — it is shared.
 */
const timedCache = new WeakMap<RankSnapshot[], TimedSnapshot[]>();

/**
 * Ranked snapshots only, chronological, each carrying its parsed instant and LP value.
 * Deriving both up front matters: a history holds up to MAX_HISTORY_ENTRIES snapshots and
 * the comparator would otherwise `Date.parse` both sides of every comparison.
 */
function timedSnapshots(history: RankSnapshot[] | undefined): readonly TimedSnapshot[] {
  if (!history) return [];
  const cached = timedCache.get(history);
  if (cached) return cached;
  const out: TimedSnapshot[] = [];
  for (const s of history) {
    const t = snapshotTime(s);
    if (Number.isNaN(t)) continue;
    const lp = snapshotLp(s);
    if (lp < 0) continue;
    out.push({ s, t, lp });
  }
  out.sort((a, b) => a.t - b.t);
  timedCache.set(history, out);
  return out;
}

function sameRank(a: RankSnapshot, b: RankSnapshot): boolean {
  return a.tier === b.tier && (a.division ?? undefined) === (b.division ?? undefined);
}

/** Division or tier crossed between two snapshots, if any. */
function rankStep(a: RankSnapshot, b: RankSnapshot): "promoted" | "demoted" | null {
  if (sameRank(a, b)) return null;
  return ladderScore(b.tier, b.division, b.lp) > ladderScore(a.tier, a.division, a.lp) ? "promoted" : "demoted";
}

/** "Emerald I", "Master" — the rank without its LP. */
export function rankLabel(tier: RankTier | undefined, division?: RankDivision): string {
  if (!tier || tier === "Unranked") return "Unranked";
  return isApexTier(tier) || !division ? tier : `${tier} ${division}`;
}

// ---------------------------------------------------------------- LP per game

export interface LpAttribution {
  matchId: string;
  queue: RankedQueue;
  /** LP moved by this game on the absolute ladder scale — only when it is the sole game between two snapshots. */
  lp: number | null;
  /** When one sync observed several games: what the whole group moved, and how many games the counters saw. */
  group: { total: number; games: number } | null;
  before: RankSnapshot;
  after: RankSnapshot;
  /** Division or tier crossed by this game (or group). */
  change: "promoted" | "demoted" | null;
  win: boolean;
}

interface Candidate {
  match: MatchSummary;
  ended: number;
}

/**
 * Picks, latest first, the games whose results add up to the counters' movement. Games that
 * would exceed the expected wins or losses are skipped. Returns null when nothing fits.
 */
function pickByComposition(candidates: Candidate[], wins: number, losses: number): Candidate[] | null {
  const picked: Candidate[] = [];
  let w = wins;
  let l = losses;
  for (let i = candidates.length - 1; i >= 0 && (w > 0 || l > 0); i--) {
    const c = candidates[i];
    if (c.match.win && w > 0) {
      picked.push(c);
      w--;
    } else if (!c.match.win && l > 0) {
      picked.push(c);
      l--;
    }
  }
  return picked.length > 0 ? picked.reverse() : null;
}

/**
 * Matches each ranked game of `queue` to the LP movement observed between the two snapshots
 * that bracket it. Exact when one game separates the snapshots; a shared group total when
 * several games were observed by a single sync; nothing when the results contradict the
 * counters or when no snapshot pair covers the game.
 */
export function attributeLp(history: RankSnapshot[] | undefined, matches: MatchSummary[], queue: RankedQueue): Map<string, LpAttribution> {
  const out = new Map<string, LpAttribution>();
  const snaps = timedSnapshots(history);
  if (snaps.length < 2) return out;
  const queueId = RANKED_QUEUE_IDS[queue];
  const games: Candidate[] = matches
    .filter((m) => m.queueId === queueId && !m.remake)
    .map((m) => ({ match: m, ended: m.endedAt || m.createdAt }))
    .sort((a, b) => a.ended - b.ended);
  if (games.length === 0) return out;

  const assigned = new Set<string>();
  // `from` and `to` grow with i, so the games a pair can claim form a sliding window over the
  // sorted list: `low` only ever moves forward instead of rescanning every game per pair.
  let low = 0;
  const candidates: Candidate[] = [];
  for (let i = 1; i < snaps.length; i++) {
    const a = snaps[i - 1];
    const b = snaps[i];
    const wins = b.s.wins - a.s.wins;
    const losses = b.s.losses - a.s.losses;
    const n = wins + losses;
    const from = a.t - API_LAG_MS;
    const to = b.t + CLOCK_SLACK_MS;
    while (low < games.length && games[low].ended <= from) low++;
    // Nothing played (decay, correction) or a season reset: no game to attribute.
    if (n <= 0 || wins < 0 || losses < 0) continue;
    candidates.length = 0;
    for (let g = low; g < games.length && games[g].ended <= to; g++) {
      if (!assigned.has(games[g].match.matchId)) candidates.push(games[g]);
    }
    if (candidates.length === 0) continue;
    const picked = pickByComposition(candidates, wins, losses);
    if (!picked) continue;
    const total = b.lp - a.lp;
    const change = rankStep(a.s, b.s);
    for (const g of picked) {
      assigned.add(g.match.matchId);
      out.set(g.match.matchId, {
        matchId: g.match.matchId,
        queue,
        lp: n === 1 ? total : null,
        group: n === 1 ? null : { total, games: n },
        before: a.s,
        after: b.s,
        change,
        win: g.match.win,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- milestones

export type MilestoneKind = "promoted" | "demoted" | "decay";

export interface Milestone {
  kind: MilestoneKind;
  queue: RankedQueue;
  /** ISO time of the snapshot that revealed it */
  t: string;
  from: RankSnapshot;
  to: RankSnapshot;
  /** LP moved on the absolute scale */
  lp: number;
  /** games the counters saw between the two snapshots (0 for decay) */
  games: number;
}

/** Promotions, demotions and decay read from consecutive snapshots, chronological. */
export function milestones(history: RankSnapshot[] | undefined, queue: RankedQueue): Milestone[] {
  const snaps = timedSnapshots(history);
  const out: Milestone[] = [];
  for (let i = 1; i < snaps.length; i++) {
    const a = snaps[i - 1];
    const b = snaps[i];
    const games = b.s.wins + b.s.losses - (a.s.wins + a.s.losses);
    const lp = b.lp - a.lp;
    if (games < 0) continue; // season reset
    if (games === 0) {
      // LP lost without playing: decay (a decay that drops a division is still decay)
      if (lp < 0) out.push({ kind: "decay", queue, t: b.s.t, from: a.s, to: b.s, lp, games: 0 });
      continue;
    }
    const step = rankStep(a.s, b.s);
    if (step) out.push({ kind: step, queue, t: b.s.t, from: a.s, to: b.s, lp, games });
  }
  return out;
}

/** "Promoted to Gold I", "Demoted to Gold II", "Decay · −25 LP" */
export function milestoneTitle(m: Milestone): string {
  const to = rankLabel(m.to.tier, m.to.division);
  return m.kind === "promoted" ? `Promoted to ${to}` : m.kind === "demoted" ? `Demoted to ${to}` : `Decay · ${formatSigned(m.lp)} LP`;
}

/** "from Gold II · +20 LP · 1 game", "Diamond IV → Emerald I · no game played" */
export function milestoneDetail(m: Milestone): string {
  const from = rankLabel(m.from.tier, m.from.division);
  const to = rankLabel(m.to.tier, m.to.division);
  if (m.kind === "decay") return from === to ? `${to} · no game played` : `${from} → ${to} · no game played`;
  return `from ${from} · ${formatSigned(m.lp)} LP · ${pluralize(m.games, "game")}`;
}

// ---------------------------------------------------------------- economics & projection

export interface LpEconomics {
  /** attributed games, groups included */
  games: number;
  /** exact wins / losses */
  wins: number;
  losses: number;
  /** average LP gained per exact win, null without one */
  avgWin: number | null;
  /** average LP lost per exact loss (positive magnitude), null without one */
  avgLoss: number | null;
  /** exact movements plus each group total counted once */
  net: number;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function lpEconomics(attributions: Iterable<LpAttribution>): LpEconomics {
  let games = 0;
  let wins = 0;
  let losses = 0;
  let winLp = 0;
  let lossLp = 0;
  let net = 0;
  const groups = new Set<string>();
  for (const a of attributions) {
    games++;
    if (a.lp !== null) {
      net += a.lp;
      if (a.win) {
        wins++;
        winLp += a.lp;
      } else {
        losses++;
        lossLp += a.lp;
      }
    } else if (a.group) {
      const key = `${a.queue}|${a.before.t}`;
      if (!groups.has(key)) {
        groups.add(key);
        net += a.group.total;
      }
    }
  }
  return {
    games,
    wins,
    losses,
    avgWin: wins > 0 ? round1(winLp / wins) : null,
    avgLoss: losses > 0 ? round1(Math.abs(lossLp) / losses) : null,
    net,
  };
}

export interface CurrentRank {
  tier: RankTier;
  division?: RankDivision;
  lp: number;
}

export type ClimbProjection =
  | {
      status: "ok";
      /** "Gold I", "Platinum IV", "Master" */
      target: string;
      lpNeeded: number;
      /** wins needed with no loss in between */
      winsInARow: number;
      /** expected games at the given winrate */
      gamesAtWinrate: number;
      /** expected LP per game at that winrate */
      perGame: number;
    }
  | { status: "unranked" | "apex" | "sample" | "not-climbing" };

/** Minimum exact wins and losses before averages mean anything. */
export const PROJECTION_MIN_SAMPLE = 3;

/** The rank reached at 100 LP from the given one. */
export function nextRankLabel(tier: RankTier, division: RankDivision | undefined): string {
  const divisionIdx = DIVISION_ORDER.indexOf(division ?? "IV");
  if (divisionIdx >= 0 && divisionIdx < DIVISION_ORDER.length - 1) return `${tier} ${DIVISION_ORDER[divisionIdx + 1]}`;
  const next = TIER_ORDER[Math.min(TIER_ORDER.length - 1, tierIndex(tier) + 1)];
  return isApexTier(next) ? next : `${next} IV`;
}

/**
 * How far the next division is at the account's LP economics and season winrate.
 * Promotion happens at 100 LP (no series since 2024); apex tiers use dynamic cutoffs.
 */
export function climbProjection(rank: CurrentRank, eco: LpEconomics, winratePct: number | null): ClimbProjection {
  if (!rank.tier || rank.tier === "Unranked") return { status: "unranked" };
  if (isApexTier(rank.tier)) return { status: "apex" };
  if (eco.wins < PROJECTION_MIN_SAMPLE || eco.losses < PROJECTION_MIN_SAMPLE || eco.avgWin === null || eco.avgLoss === null || eco.avgWin <= 0) {
    return { status: "sample" };
  }
  const lpNeeded = Math.max(1, 100 - Math.max(0, rank.lp));
  const p = Math.min(1, Math.max(0, (winratePct ?? 50) / 100));
  const perGame = p * eco.avgWin - (1 - p) * eco.avgLoss;
  if (perGame <= 0) return { status: "not-climbing" };
  return {
    status: "ok",
    target: nextRankLabel(rank.tier, rank.division),
    lpNeeded,
    winsInARow: Math.ceil(lpNeeded / eco.avgWin),
    gamesAtWinrate: Math.ceil(lpNeeded / perGame),
    perGame: round1(perGame),
  };
}

// ---------------------------------------------------------------- rank change between two syncs

export interface RankRef {
  tier: RankTier;
  division?: RankDivision;
  lp: number;
}

export interface RankChange {
  queue: RankedQueue;
  kind: "promoted" | "demoted";
  from: RankRef;
  to: RankRef;
}

type RankFields = Pick<Account, "rankTier" | "rankDivision" | "leaguePoints" | "flexRankTier" | "flexRankDivision" | "flexLeaguePoints">;

function rankOf(account: RankFields, queue: RankedQueue): RankRef {
  return queue === "solo"
    ? { tier: account.rankTier ?? "Unranked", division: account.rankDivision, lp: account.leaguePoints ?? 0 }
    : { tier: account.flexRankTier ?? "Unranked", division: account.flexRankDivision, lp: account.flexLeaguePoints ?? 0 };
}

/**
 * Divisions or tiers crossed between two states of the same account. A first placement
 * (unranked before) is not a promotion, and neither is losing the rank at a season reset.
 */
export function rankChange(before: RankFields, after: RankFields): RankChange[] {
  const out: RankChange[] = [];
  for (const queue of ["solo", "flex"] as RankedQueue[]) {
    const from = rankOf(before, queue);
    const to = rankOf(after, queue);
    if (from.tier === "Unranked" || to.tier === "Unranked") continue;
    if (from.tier === to.tier && (from.division ?? undefined) === (to.division ?? undefined)) continue;
    const kind = ladderScore(to.tier, to.division, to.lp) > ladderScore(from.tier, from.division, from.lp) ? "promoted" : "demoted";
    out.push({ queue, kind, from, to });
  }
  return out;
}

export function describeRankChange(change: RankChange, account: Pick<Account, "summonerName">): { title: string; description: string } {
  return {
    title: `${change.kind === "promoted" ? "Promoted to" : "Demoted to"} ${rankLabel(change.to.tier, change.to.division)}`,
    description: `${account.summonerName} · ${RANKED_QUEUE_LABEL[change.queue]} · from ${rankLabel(change.from.tier, change.from.division)}`,
  };
}

// ---------------------------------------------------------------- today

export function startOfToday(now: number = Date.now()): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export interface QueueDay {
  lp: number;
  games: number;
  wins: number;
  losses: number;
  /** false when tracking started today (the figures are "since tracking began") */
  coversWindow: boolean;
}

export interface AccountDay {
  account: Account;
  solo: QueueDay | null;
  flex: QueueDay | null;
  lp: number;
  games: number;
  wins: number;
  losses: number;
}

function queueDay(history: RankSnapshot[] | undefined, since: number, now: number): QueueDay | null {
  const delta = lpDelta(history, now - since, now);
  if (!delta || delta.games === 0) return null;
  return { lp: delta.delta, games: delta.games, wins: delta.wins, losses: delta.losses, coversWindow: delta.coversWindow };
}

/** What an account did since local midnight, per queue, from its snapshots alone. */
export function todayProgress(account: Account, now: number = Date.now()): AccountDay {
  const since = startOfToday(now);
  const solo = queueDay(account.rankHistory, since, now);
  const flex = queueDay(account.flexRankHistory, since, now);
  const queues = [solo, flex].filter((q): q is QueueDay => !!q);
  return {
    account,
    solo,
    flex,
    lp: queues.reduce((s, q) => s + q.lp, 0),
    games: queues.reduce((s, q) => s + q.games, 0),
    wins: queues.reduce((s, q) => s + q.wins, 0),
    losses: queues.reduce((s, q) => s + q.losses, 0),
  };
}

export interface VaultDay {
  lp: number;
  games: number;
  wins: number;
  losses: number;
  /** accounts that played today, in vault order */
  played: AccountDay[];
}

export function vaultToday(accounts: readonly Account[], now: number = Date.now()): VaultDay {
  const played = accounts.map((a) => todayProgress(a, now)).filter((d) => d.games > 0);
  return {
    lp: played.reduce((s, d) => s + d.lp, 0),
    games: played.reduce((s, d) => s + d.games, 0),
    wins: played.reduce((s, d) => s + d.wins, 0),
    losses: played.reduce((s, d) => s + d.losses, 0),
    played,
  };
}
