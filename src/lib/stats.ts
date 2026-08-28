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
  return [...matches].filter((m) => !m.remake).sort((a, b) => b.createdAt - a.createdAt);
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

function avg(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export function summarize(input: MatchSummary[]): StatsSummary {
  const matches = playable(input);
  const games = matches.length;
  const wins = matches.filter((m) => m.win).length;
  const losses = games - wins;
  const kills = matches.reduce((s, m) => s + m.kills, 0);
  const deaths = matches.reduce((s, m) => s + m.deaths, 0);
  const assists = matches.reduce((s, m) => s + m.assists, 0);
  return {
    games,
    wins,
    losses,
    winrate: games > 0 ? (wins / games) * 100 : null,
    avgKills: games ? kills / games : 0,
    avgDeaths: games ? deaths / games : 0,
    avgAssists: games ? assists / games : 0,
    kda: deaths === 0 ? kills + assists : (kills + assists) / deaths,
    avgCsPerMin: avg(matches.map((m) => m.csPerMin)),
    avgDamage: avg(matches.map((m) => m.damage)),
    avgVision: avg(matches.map((m) => m.visionScore)),
    avgKillParticipation: avg(matches.map((m) => m.killParticipation)),
    avgDurationSec: avg(matches.map((m) => m.duration)),
  };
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
  const matches = playable(input).reverse();
  let best = 0;
  let run = 0;
  for (const m of matches) {
    run = m.win ? run + 1 : 0;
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
    const list = groups.get(m.championId) ?? [];
    list.push(m);
    groups.set(m.championId, list);
  }
  const result: ChampionStats[] = [];
  for (const [championId, list] of groups) {
    const s = summarize(list);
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
  const matches = playable(input).filter((m) => m.role !== "UNKNOWN");
  const total = matches.length;
  const result: RoleStats[] = [];
  for (const role of ROLE_ORDER) {
    if (role === "UNKNOWN") continue;
    const list = matches.filter((m) => m.role === role);
    if (list.length === 0) continue;
    const wins = list.filter((m) => m.win).length;
    result.push({ role, games: list.length, wins, winrate: (wins / list.length) * 100, share: total ? list.length / total : 0 });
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
  const pick = (fn: (m: MatchSummary) => number) => matches.reduce((best, m) => (fn(m) > fn(best) ? m : best), matches[0]);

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
      const entry = map.get(t.name) ?? { games: 0, wins: 0 };
      entry.games++;
      if (m.win) entry.wins++;
      map.set(t.name, entry);
    }
  }
  return [...map.entries()]
    .filter(([, v]) => v.games >= minGames)
    .map(([name, v]) => ({ name, games: v.games, wins: v.wins, winrate: (v.wins / v.games) * 100 }))
    .sort((a, b) => b.games - a.games || b.winrate - a.winrate);
}

export function lastPlayedAt(input: MatchSummary[]): number | null {
  if (input.length === 0) return null;
  return Math.max(...input.map((m) => m.endedAt || m.createdAt));
}

export type QueueScope = "all" | "ranked";

export function scopeMatches(input: MatchSummary[], scope: QueueScope): MatchSummary[] {
  return scope === "ranked" ? input.filter((m) => m.ranked) : input;
}
