import type { Account } from "@/types/account";
import { ladderScore } from "@/lib/rank";
import { lpDelta } from "@/lib/rank-history";
import { getDecayInfo } from "@/lib/decay";

export type SortKey = "custom" | "rank" | "lp7d" | "winrate" | "name" | "decay" | "lastPlayed";

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "custom", label: "Custom order" },
  { value: "rank", label: "Highest rank" },
  { value: "lp7d", label: "LP gained this week" },
  { value: "winrate", label: "Winrate" },
  { value: "decay", label: "Decay urgency" },
  { value: "lastPlayed", label: "Recently played" },
  { value: "name", label: "Name" },
];

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function weeklyLp(account: Account, now = Date.now()): number | null {
  return lpDelta(account.rankHistory, WEEK_MS, now)?.delta ?? null;
}

export function worstDecay(account: Account): number | null {
  const solo = getDecayInfo(account.soloDecayDays, account.decayLastUpdated).days;
  const flex = getDecayInfo(account.flexDecayDays, account.decayLastUpdated).days;
  const values = [solo, flex].filter((d): d is number => d !== undefined && d >= 0);
  return values.length ? Math.min(...values) : null;
}

function soloWinrate(account: Account): number | null {
  const games = (account.wins ?? 0) + (account.losses ?? 0);
  return games > 0 ? (account.wins ?? 0) / games : null;
}

function byNullableDesc(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
}

export function sortAccounts(accounts: Account[], key: SortKey, now = Date.now()): Account[] {
  const list = [...accounts];
  switch (key) {
    case "rank":
      return list.sort(
        (a, b) =>
          ladderScore(b.rankTier, b.rankDivision, b.leaguePoints) - ladderScore(a.rankTier, a.rankDivision, a.leaguePoints) ||
          ladderScore(b.flexRankTier, b.flexRankDivision, b.flexLeaguePoints) - ladderScore(a.flexRankTier, a.flexRankDivision, a.flexLeaguePoints),
      );
    case "lp7d":
      return list.sort((a, b) => byNullableDesc(weeklyLp(a, now), weeklyLp(b, now)));
    case "winrate":
      return list.sort((a, b) => byNullableDesc(soloWinrate(a), soloWinrate(b)));
    case "decay":
      return list.sort((a, b) => {
        const da = worstDecay(a);
        const db = worstDecay(b);
        if (da === null && db === null) return 0;
        if (da === null) return 1;
        if (db === null) return -1;
        return da - db;
      });
    case "lastPlayed":
      return list.sort((a, b) =>
        byNullableDesc(a.lastPlayedAt ? new Date(a.lastPlayedAt).getTime() : null, b.lastPlayedAt ? new Date(b.lastPlayedAt).getTime() : null),
      );
    case "name":
      return list.sort((a, b) => a.summonerName.localeCompare(b.summonerName, undefined, { sensitivity: "base" }));
    case "custom":
    default:
      return list;
  }
}

export interface AccountFilters {
  query: string;
  tier: string;
  region: string;
  tag: string;
}

export const EMPTY_FILTERS: AccountFilters = { query: "", tier: "all", region: "all", tag: "all" };

export function hasActiveFilters(filters: AccountFilters): boolean {
  return filters.query.trim() !== "" || filters.tier !== "all" || filters.region !== "all" || filters.tag !== "all";
}

export function filterAccounts(accounts: Account[], filters: AccountFilters): Account[] {
  const query = filters.query.trim().toLowerCase();
  return accounts.filter((account) => {
    if (query) {
      const haystack = [account.summonerName, account.accountName, account.login, ...(account.tags ?? []), account.notes ?? ""]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    if (filters.tier !== "all" && account.rankTier !== filters.tier && account.flexRankTier !== filters.tier) return false;
    if (filters.region !== "all" && account.region !== filters.region) return false;
    if (filters.tag !== "all" && !(account.tags ?? []).some((t) => t.toLowerCase() === filters.tag.toLowerCase())) return false;
    return true;
  });
}

export function collectTags(accounts: Account[]): string[] {
  const seen = new Map<string, string>();
  for (const account of accounts) {
    for (const tag of account.tags ?? []) {
      const key = tag.toLowerCase();
      if (!seen.has(key)) seen.set(key, tag);
    }
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}
