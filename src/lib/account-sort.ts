import type { Account } from "@/types/account";
import { ladderScore } from "@/lib/rank";
import { lpDelta } from "@/lib/rank-history";
import { worstAccountDecay } from "@/lib/decay";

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

export function worstDecay(account: Account, now = Date.now()): number | null {
  return worstAccountDecay(account, now);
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

/**
 * Sorts on a key computed once per account rather than inside the comparator.
 * The keys here are not cheap — a 7-day LP delta walks a rank history of up to 500
 * snapshots — and a comparator would recompute them O(n log n) times.
 */
function sortByKey(accounts: Account[], keyOf: (account: Account) => number | null, compare: (a: number | null, b: number | null) => number): Account[] {
  return accounts
    .map((account) => ({ account, key: keyOf(account) }))
    .sort((a, b) => compare(a.key, b.key))
    .map((entry) => entry.account);
}

function byNullableAsc(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}

// A shared collator: `localeCompare` with options builds a new one on every call.
const nameCollator = new Intl.Collator(undefined, { sensitivity: "base" });

export function sortAccounts(accounts: Account[], key: SortKey, now = Date.now()): Account[] {
  switch (key) {
    case "rank": {
      // Two scores per account, so the flex tie-break stays available without recomputing.
      return accounts
        .map((account) => ({
          account,
          solo: ladderScore(account.rankTier, account.rankDivision, account.leaguePoints),
          flex: ladderScore(account.flexRankTier, account.flexRankDivision, account.flexLeaguePoints),
        }))
        .sort((a, b) => b.solo - a.solo || b.flex - a.flex)
        .map((entry) => entry.account);
    }
    case "lp7d":
      return sortByKey(accounts, (a) => weeklyLp(a, now), byNullableDesc);
    case "winrate":
      return sortByKey(accounts, soloWinrate, byNullableDesc);
    case "decay":
      return sortByKey(accounts, (a) => worstDecay(a, now), byNullableAsc);
    case "lastPlayed":
      return sortByKey(accounts, (a) => (a.lastPlayedAt ? new Date(a.lastPlayedAt).getTime() : null), byNullableDesc);
    case "name":
      return [...accounts].sort((a, b) => nameCollator.compare(a.summonerName, b.summonerName));
    case "custom":
    default:
      return [...accounts];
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
