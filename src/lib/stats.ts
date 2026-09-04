import type { MatchSummary, Role } from "@/types/stats";

export const ROLE_ORDER: Role[] = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY", "UNKNOWN"];

export const ROLE_LABEL: Record<Role, string> = {
  TOP: "Top",
  JUNGLE: "Jungle",
  MIDDLE: "Mid",
  BOTTOM: "Bot",
  UTILITY: "Support",
  UNKNOWN: "—",
};

/** Newest first. Remakes are excluded from every statistic. */
export function playable(matches: MatchSummary[]): MatchSummary[] {
  // `filter` already returns a fresh array, so copying first would only allocate twice.
  return matches.filter((m) => !m.remake).sort((a, b) => b.createdAt - a.createdAt);
}

export interface StatsSummary {
  games: number;
  wins: number;
  losses: number;
  winrate: number | null;
  avgKills: number;
  avgDeaths: number;
  avgAssists: number;
  kda: number;
  avgCsPerMin: number;
  avgDamage: number;
  avgVision: number;
  avgKillParticipation: number;
  avgDurationSec: number;
}

/**
 * Totals over a list already filtered by `playable`. One pass instead of the nine the
 * separate reduce/map/avg calls used to make, and no intermediate arrays.
 * Sums are accumulated in list order, so the averages are bit-for-bit the same.
 */
function summarizePlayable(matches: MatchSummary[]): StatsSummary {
  const games = matches.length;
  let wins = 0;
  let kills = 0;
  let deaths = 0;
  let assists = 0;
  let csPerMin = 0;
  let damage = 0;
  let vision = 0;
  let killParticipation = 0;
  let duration = 0;
  for (const m of matches) {
    if (m.win) wins++;
    kills += m.kills;
    deaths += m.deaths;
    assists += m.assists;
    csPerMin += m.csPerMin;
    damage += m.damage;
    vision += m.visionScore;
    killParticipation += m.killParticipation;
    duration += m.duration;
  }
  const mean = (total: number) => (games === 0 ? 0 : total / games);
  return {
    games,
    wins,
    losses: games - wins,
    winrate: games > 0 ? (wins / games) * 100 : null,
    avgKills: games ? kills / games : 0,
    avgDeaths: games ? deaths / games : 0,
    avgAssists: games ? assists / games : 0,
    kda: deaths === 0 ? kills + assists : (kills + assists) / deaths,
    avgCsPerMin: mean(csPerMin),
    avgDamage: mean(damage),
    avgVision: mean(vision),
    avgKillParticipation: mean(killParticipation),
    avgDurationSec: mean(duration),
  };
}

export function summarize(input: MatchSummary[]): StatsSummary {
  return summarizePlayable(playable(input));
}

export interface Streak {
  kind: "win" | "loss" | "none";
  length: number;
}

export function currentStreak(input: MatchSummary[]): Streak {
  const matches = playable(input);
  if (matches.length === 0) return { kind: "none", length: 0 };
  const kind = matches[0].win ? "win" : "loss";
  let length = 0;
  for (const m of matches) {
    if ((m.win ? "win" : "loss") !== kind) break;
    length++;
  }
  return { kind, length };
}

export function longestWinStreak(input: MatchSummary[]): number {
  // Walked oldest-first without reversing the array.
  const matches = playable(input);
  let best = 0;
  let run = 0;
  for (let i = matches.length - 1; i >= 0; i--) {
    run = matches[i].win ? run + 1 : 0;
    if (run > best) best = run;
  }
  return best;
}

/** Last `count` results, newest first. */
export function recentForm(input: MatchSummary[], count = 10): boolean[] {
  return playable(input)
    .slice(0, count)
    .map((m) => m.win);
}

export interface ChampionStats {
  championId: number;
  champion: string;
  championKey: string;
  games: number;
  wins: number;
  losses: number;
  winrate: number;
  kda: number;
  avgKills: number;
  avgDeaths: number;
  avgAssists: number;
  avgCsPerMin: number;
  avgDamage: number;
}

export function championBreakdown(input: MatchSummary[]): ChampionStats[] {
  const groups = new Map<number, MatchSummary[]>();
  for (const m of playable(input)) {
    const list = groups.get(m.championId);
    if (list) list.push(m);
    else groups.set(m.championId, [m]);
  }
  const result: ChampionStats[] = [];
  for (const [championId, list] of groups) {
    // The groups come out of an already filtered and sorted list: re-running `playable`
    // on each of them would only re-filter and re-sort what is already in order.
    const s = summarizePlayable(list);
    result.push({
      championId,
      champion: list[0].champion,
      championKey: list[0].championKey,
      games: s.games,
      wins: s.wins,
      losses: s.losses,
      winrate: s.winrate ?? 0,
      kda: s.kda,
      avgKills: s.avgKills,
      avgDeaths: s.avgDeaths,
      avgAssists: s.avgAssists,
      avgCsPerMin: s.avgCsPerMin,
      avgDamage: s.avgDamage,
    });
  }
  return result.sort((a, b) => b.games - a.games || b.winrate - a.winrate || a.champion.localeCompare(b.champion));
}

export interface RoleStats {
  role: Role;
  games: number;
  wins: number;
  winrate: number;
  share: number;
}

export function roleBreakdown(input: MatchSummary[]): RoleStats[] {
  // Counted in one pass instead of one filter per role.
  const tally = new Map<Role, { games: number; wins: number }>();
  let total = 0;
  for (const m of playable(input)) {
    if (m.role === "UNKNOWN") continue;
    total++;
    const entry = tally.get(m.role);
    if (entry) {
      entry.games++;
      if (m.win) entry.wins++;
    } else {
      tally.set(m.role, { games: 1, wins: m.win ? 1 : 0 });
    }
  }
  const result: RoleStats[] = [];
  for (const role of ROLE_ORDER) {
    if (role === "UNKNOWN") continue;
    const entry = tally.get(role);
    if (!entry) continue;
    result.push({ role, games: entry.games, wins: entry.wins, winrate: (entry.wins / entry.games) * 100, share: total ? entry.games / total : 0 });
  }
  return result.sort((a, b) => b.games - a.games);
}

/**
 * Performance score on a 0–10 scale. Rewards KDA, kill participation, damage share and
 * farming (vision for supports), with a small bonus for winning. Deterministic and cheap.
 */
export function performanceScore(m: MatchSummary): number {
  const kda = (m.kills + m.assists) / Math.max(1, m.deaths);
  const kdaScore = Math.min(kda, 8) / 8;
  const kpScore = Math.min(m.killParticipation / 0.7, 1);
  const dmgScore = Math.min(m.damageShare / 0.3, 1);
  const farmScore =
    m.role === "UTILITY"
      ? Math.min(m.visionScore / Math.max(1, m.duration / 60) / 2, 1)
      : Math.min(m.csPerMin / 8.5, 1);
  const resultBonus = m.win ? 1 : 0.35;
  const score = kdaScore * 2.5 + kpScore * 2.5 + dmgScore * 2.5 + farmScore * 1.5 + resultBonus;
  return Math.round(Math.min(10, score) * 10) / 10;
}

export const MVP_THRESHOLD = 8;

export function isMvp(m: MatchSummary): boolean {
  return performanceScore(m) >= MVP_THRESHOLD;
}

export interface RecordEntry {
  label: string;
  value: string;
  match: MatchSummary;
}

export function records(input: MatchSummary[]): RecordEntry[] {
  const matches = playable(input);
  if (matches.length === 0) return [];
  // The score of the current best is carried along, so each match is scored exactly once.
  const pick = (fn: (m: MatchSummary) => number) => {
    let best = matches[0];
    let bestValue = fn(best);
    for (let i = 1; i < matches.length; i++) {
      const value = fn(matches[i]);
      if (value > bestValue) {
        best = matches[i];
        bestValue = value;
      }
    }
    return best;
  };

  const bestKda = pick((m) => (m.kills + m.assists) / Math.max(1, m.deaths));
  const mostKills = pick((m) => m.kills);
  const mostDamage = pick((m) => m.damage);
  const bestFarm = pick((m) => m.csPerMin);
  const longest = pick((m) => m.duration);
  const multi = pick((m) => m.largestMultiKill);
  const topScore = pick(performanceScore);

  const out: RecordEntry[] = [
    {
      label: "Best KDA",
      value: bestKda.deaths === 0 ? "Perfect" : ((bestKda.kills + bestKda.assists) / bestKda.deaths).toFixed(1),
      match: bestKda,
    },
    { label: "Most kills", value: `${mostKills.kills}`, match: mostKills },
    { label: "Most damage", value: Math.round(mostDamage.damage).toLocaleString("en-US"), match: mostDamage },
    { label: "Best farming", value: `${bestFarm.csPerMin.toFixed(1)} cs/min`, match: bestFarm },
    { label: "Top performance", value: `${performanceScore(topScore).toFixed(1)} / 10`, match: topScore },
    { label: "Longest game", value: `${Math.floor(longest.duration / 60)} min`, match: longest },
  ];
  if (multi.largestMultiKill >= 3) {
    const names: Record<number, string> = { 3: "Triple kill", 4: "Quadra kill", 5: "Penta kill" };
    out.splice(4, 0, { label: "Biggest multi-kill", value: names[multi.largestMultiKill] ?? `${multi.largestMultiKill}x`, match: multi });
  }
  return out;
}

export interface TeammateStats {
  name: string;
  games: number;
  wins: number;
  winrate: number;
}

/** Players who appeared on the account's team at least `minGames` times. */
export function frequentTeammates(input: MatchSummary[], minGames = 2): TeammateStats[] {
  const map = new Map<string, { games: number; wins: number }>();
  for (const m of playable(input)) {
    for (const t of m.teammates) {
      if (!t.name) continue;
      const entry = map.get(t.name);
      if (entry) {
        entry.games++;
        if (m.win) entry.wins++;
      } else {
        map.set(t.name, { games: 1, wins: m.win ? 1 : 0 });
      }
    }
  }
  return [...map.entries()]
    .filter(([, v]) => v.games >= minGames)
    .map(([name, v]) => ({ name, games: v.games, wins: v.wins, winrate: (v.wins / v.games) * 100 }))
    .sort((a, b) => b.games - a.games || b.winrate - a.winrate);
}

export function lastPlayedAt(input: MatchSummary[]): number | null {
  if (input.length === 0) return null;
  // A loop rather than `Math.max(...array)`: no intermediate array, and no argument-count
  // ceiling should the cache ever grow past a few hundred matches.
  let latest = -Infinity;
  for (const m of input) {
    const at = m.endedAt || m.createdAt;
    if (at > latest) latest = at;
  }
  return latest;
}

export type QueueScope = "all" | "ranked";

export function scopeMatches(input: MatchSummary[], scope: QueueScope): MatchSummary[] {
  return scope === "ranked" ? input.filter((m) => m.ranked) : input;
}
