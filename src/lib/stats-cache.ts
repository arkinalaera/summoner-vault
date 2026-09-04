import type { AccountStats, ChampionMastery, MatchSummary } from "@/types/stats";

/**
 * Two-level cache for detailed statistics.
 *  - Match summaries are immutable, so they are cached by (matchId, puuid) and survive across
 *    syncs. The PUUID is part of the key because a summary is written from one player's point
 *    of view: two vault accounts in the same game (a custom game, a flex premade) each get
 *    their own entry instead of overwriting each other.
 *  - Per-account stats only store the list of matchIds + mastery, rebuilt from the match cache.
 * Both are persisted to localStorage (debounced) and degrade gracefully when it is unavailable.
 */

const MATCH_CACHE_KEY = "sv_match_cache_v1";
const STATS_CACHE_KEY = "sv_stats_cache_v1";
const MAX_CACHED_MATCHES = 1200;
const MAX_MATCHES_PER_ACCOUNT = 60;

export const STATS_TTL_MS = 30 * 60 * 1000;

interface StoredStats {
  puuid: string;
  fetchedAt: number;
  matchIds: string[];
  mastery: ChampionMastery[];
  partial?: boolean;
}

function storage(): Storage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

function readJson<T>(key: string, fallback: T): T {
  const store = storage();
  if (!store) return fallback;
  try {
    const raw = store.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.warn(`[stats-cache] Failed to persist ${key}:`, error);
  }
}

function debounce(fn: () => void, ms: number): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn();
    }, ms);
  };
}

// ---------------------------------------------------------------- matches

function matchKey(matchId: string, puuid: string): string {
  return `${matchId}|${puuid}`;
}

let matches: Map<string, MatchSummary> | null = null;

function loadMatches(): Map<string, MatchSummary> {
  if (matches) return matches;
  const stored = readJson<MatchSummary[]>(MATCH_CACHE_KEY, []);
  matches = new Map(stored.filter((m) => m && m.matchId).map((m) => [matchKey(m.matchId, m.puuid ?? ""), m]));
  return matches;
}

const persistMatches = debounce(() => {
  const map = loadMatches();
  let list = [...map.values()];
  if (list.length > MAX_CACHED_MATCHES) {
    list = list.sort((a, b) => b.createdAt - a.createdAt).slice(0, MAX_CACHED_MATCHES);
    matches = new Map(list.map((m) => [matchKey(m.matchId, m.puuid ?? ""), m]));
  }
  writeJson(MATCH_CACHE_KEY, list);
}, 250);

export const matchCache = {
  get(matchId: string, puuid: string): MatchSummary | undefined {
    return loadMatches().get(matchKey(matchId, puuid));
  },
  has(matchId: string, puuid: string): boolean {
    return loadMatches().has(matchKey(matchId, puuid));
  },
  set(match: MatchSummary): void {
    loadMatches().set(matchKey(match.matchId, match.puuid ?? ""), match);
    persistMatches();
  },
  size(): number {
    return loadMatches().size;
  },
  clear(): void {
    matches = new Map();
    storage()?.removeItem(MATCH_CACHE_KEY);
  },
};

// ---------------------------------------------------------------- per-account stats

let stats: Record<string, StoredStats> | null = null;

function loadStats(): Record<string, StoredStats> {
  if (stats) return stats;
  stats = readJson<Record<string, StoredStats>>(STATS_CACHE_KEY, {});
  return stats;
}

const persistStats = debounce(() => writeJson(STATS_CACHE_KEY, loadStats()), 250);

export const statsCache = {
  get(puuid: string): AccountStats | undefined {
    const entry = loadStats()[puuid];
    if (!entry) return undefined;
    const list = entry.matchIds.map((id) => matchCache.get(id, puuid)).filter((m): m is MatchSummary => !!m);
    return {
      puuid,
      fetchedAt: entry.fetchedAt,
      matches: list.sort((a, b) => b.createdAt - a.createdAt),
      mastery: entry.mastery,
      partial: entry.partial,
    };
  },
  /** Stores stats, merging the match list with what was already known for this account. */
  set(next: AccountStats): AccountStats {
    const store = loadStats();
    const previous = store[next.puuid];
    const ids = new Set<string>(next.matches.map((m) => m.matchId));
    for (const m of next.matches) matchCache.set({ ...m, puuid: m.puuid || next.puuid });
    if (previous) {
      for (const id of previous.matchIds) ids.add(id);
    }
    const ordered = [...ids]
      .map((id) => matchCache.get(id, next.puuid))
      .filter((m): m is MatchSummary => !!m)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, MAX_MATCHES_PER_ACCOUNT);
    store[next.puuid] = {
      puuid: next.puuid,
      fetchedAt: next.fetchedAt,
      matchIds: ordered.map((m) => m.matchId),
      mastery: next.mastery,
      partial: next.partial,
    };
    persistStats();
    return { ...next, matches: ordered };
  },
  remove(puuid: string): void {
    const store = loadStats();
    delete store[puuid];
    persistStats();
  },
  clear(): void {
    stats = {};
    storage()?.removeItem(STATS_CACHE_KEY);
  },
};

export function isStatsFresh(entry: AccountStats | undefined, now: number = Date.now()): boolean {
  return !!entry && now - entry.fetchedAt < STATS_TTL_MS;
}

export function clearAllStatsCaches(): void {
  matchCache.clear();
  statsCache.clear();
}

/** Approximate size of the persisted caches, for the Settings › Data section. */
export function cacheFootprint(): { matches: number; accounts: number; bytes: number } {
  const store = storage();
  const bytes = store
    ? (store.getItem(MATCH_CACHE_KEY)?.length ?? 0) + (store.getItem(STATS_CACHE_KEY)?.length ?? 0)
    : 0;
  return { matches: matchCache.size(), accounts: Object.keys(loadStats()).length, bytes };
}
