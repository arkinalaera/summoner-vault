import type { RankDivision, RankTier, Region } from "@/types/account";
import type { AccountStats, ChampionMastery, MatchSummary, MatchTeammate, Role } from "@/types/stats";
import { getChampionIconUrl, getChampionMap, getProfileIconUrl } from "@/lib/ddragon";
import { isStatsFresh, matchCache, statsCache } from "@/lib/stats-cache";

// ---------------------------------------------------------------------------
// API key
// ---------------------------------------------------------------------------

// Summoner Vault ships no key: every player brings their own from developer.riotgames.com.
// A shared key would be rate limited across everyone and expire every 24 h, so without one
// requests fail here instead of firing rejected calls at Riot.
let RIOT_API_KEY = "";

/** The key stored by the desktop app, or "" when the player has not set one. */
async function storedApiKey(): Promise<string> {
  try {
    const api = window.api;
    if (api?.getRiotApiKey) {
      const key = await api.getRiotApiKey();
      if (key && key.trim().length > 0) return key.trim();
    }
  } catch (error) {
    console.warn("Failed to read the stored Riot API key:", error);
  }
  return "";
}

if (typeof window !== "undefined") {
  storedApiKey().then((key) => {
    RIOT_API_KEY = key;
  });
}

/** Reload the API key after the user changed it in Settings. */
export async function reloadApiKey(): Promise<void> {
  RIOT_API_KEY = await storedApiKey();
}

/** True once the player has configured a key; Riot API calls fail without one. */
export function hasApiKey(): boolean {
  return RIOT_API_KEY.length > 0;
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export type RiotErrorKind = "missing-key" | "invalid-key" | "not-found" | "rate-limited" | "network" | "unavailable" | "unknown";

export class RiotApiError extends Error {
  kind: RiotErrorKind;
  status?: number;
  retryAfterMs?: number;

  constructor(kind: RiotErrorKind, message: string, status?: number, retryAfterMs?: number) {
    super(message);
    this.name = "RiotApiError";
    this.kind = kind;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

function errorFromStatus(status: number, retryAfterMs?: number): RiotApiError {
  switch (status) {
    case 401:
    case 403:
      return new RiotApiError("invalid-key", "Riot API key expired or invalid. Update it in Settings.", status);
    case 404:
      return new RiotApiError("not-found", "Riot ID not found. Check the name#tag and the region.", status);
    case 429:
      return new RiotApiError("rate-limited", "Riot API rate limit reached. Wait a moment and try again.", status, retryAfterMs);
    case 500:
    case 502:
    case 503:
    case 504:
      return new RiotApiError("unavailable", "Riot API is temporarily unavailable. Try again in a few minutes.", status);
    default:
      return new RiotApiError("unknown", `Riot API request failed (${status}).`, status);
  }
}

/** Raised instead of calling Riot when the player has not configured a key. */
export function missingApiKeyError(): RiotApiError {
  return new RiotApiError("missing-key", "Add your own Riot API key in Settings — Summoner Vault does not ship one.");
}

export function toRiotError(error: unknown): RiotApiError {
  if (error instanceof RiotApiError) return error;
  if (error instanceof TypeError) {
    return new RiotApiError("network", "No connection to the Riot API. Check your internet connection.");
  }
  return new RiotApiError("unknown", error instanceof Error ? error.message : "Unknown Riot API error.");
}

export interface RiotErrorDescription {
  kind: RiotErrorKind;
  title: string;
  description: string;
  /** true when the fix is in Settings (API key) */
  actionable: boolean;
}

export function describeRiotError(error: unknown): RiotErrorDescription {
  const err = toRiotError(error);
  const titles: Record<RiotErrorKind, string> = {
    "missing-key": "Riot API key needed",
    "invalid-key": "API key rejected",
    "not-found": "Riot ID not found",
    "rate-limited": "Rate limit reached",
    network: "No connection",
    unavailable: "Riot API unavailable",
    unknown: "Sync failed",
  };
  return {
    kind: err.kind,
    title: titles[err.kind],
    description: err.message,
    actionable: err.kind === "invalid-key" || err.kind === "missing-key",
  };
}

// ---------------------------------------------------------------------------
// Rate limiting (development keys: 20 req/s and 100 req/2 min)
// ---------------------------------------------------------------------------

interface RateWindow {
  limit: number;
  windowMs: number;
}

class RateLimiter {
  private timestamps: number[] = [];

  constructor(private windows: RateWindow[]) {}

  async acquire(): Promise<void> {
    for (;;) {
      const now = Date.now();
      let wait = 0;
      for (const w of this.windows) {
        const recent = this.timestamps.filter((t) => now - t < w.windowMs);
        if (recent.length >= w.limit) {
          wait = Math.max(wait, recent[0] + w.windowMs - now + 10);
        }
      }
      if (wait <= 0) break;
      await delay(wait);
    }
    this.timestamps.push(Date.now());
    const cutoff = Date.now() - Math.max(...this.windows.map((w) => w.windowMs));
    while (this.timestamps.length && this.timestamps[0] < cutoff) this.timestamps.shift();
  }

  /** How many requests can still be made in the slowest window. */
  remaining(): number {
    const now = Date.now();
    const slow = this.windows[this.windows.length - 1];
    return Math.max(0, slow.limit - this.timestamps.filter((t) => now - t < slow.windowMs).length);
  }
}

const limiter = new RateLimiter([
  { limit: 18, windowMs: 1_000 },
  { limit: 95, windowMs: 120_000 },
]);

export function remainingRequestBudget(): number {
  return limiter.remaining();
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function riotFetch(url: string, attempt = 0): Promise<Response> {
  if (!RIOT_API_KEY) throw missingApiKeyError();
  await limiter.acquire();
  let response: Response;
  try {
    response = await fetch(url, { headers: { "X-Riot-Token": RIOT_API_KEY } });
  } catch (error) {
    throw toRiotError(error);
  }

  if (response.status === 429) {
    const header = response.headers.get("Retry-After");
    const retryAfterMs = header ? Math.max(1000, parseInt(header, 10) * 1000) : 2000;
    if (attempt < 2) {
      console.warn(`[riot-api] Rate limited, retrying in ${retryAfterMs}ms`);
      await delay(retryAfterMs);
      return riotFetch(url, attempt + 1);
    }
    throw errorFromStatus(429, retryAfterMs);
  }

  if (!response.ok) {
    throw errorFromStatus(response.status);
  }
  return response;
}

async function riotJson<T>(url: string): Promise<T> {
  const response = await riotFetch(url);
  return (await response.json()) as T;
}

// The cheapest endpoint that still needs a key: it takes no identifier and returns a small
// payload, so it tells us whether Riot accepts the key without touching a player's data.
const KEY_CHECK_URL = "https://euw1.api.riotgames.com/lol/status/v4/platform-data";

/**
 * Checks a key with Riot before it is stored, so a mistyped or expired one is refused there
 * and then instead of silently breaking every later sync.
 *
 * Deliberately skips the rate limiter: this is a single user-initiated probe with a key that
 * is not the stored one, and it must not queue behind a sync in progress.
 *
 * @throws RiotApiError when the key is blank, rejected, or Riot cannot be reached
 */
export async function validateApiKey(key: string): Promise<void> {
  const candidate = key.trim();
  if (!candidate) throw missingApiKeyError();
  let response: Response;
  try {
    response = await fetch(KEY_CHECK_URL, { headers: { "X-Riot-Token": candidate } });
  } catch (error) {
    throw toRiotError(error);
  }
  if (!response.ok) throw errorFromStatus(response.status);
}

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------

const REGION_ROUTING: Record<Region, string> = {
  EUW: "europe",
  EUNE: "europe",
  NA: "americas",
  BR: "americas",
  LAN: "americas",
  LAS: "americas",
  OCE: "sea",
  KR: "asia",
  JP: "asia",
  RU: "europe",
  TR: "europe",
};

const REGION_PLATFORM: Record<Region, string> = {
  EUW: "euw1",
  EUNE: "eun1",
  NA: "na1",
  BR: "br1",
  LAN: "la1",
  LAS: "la2",
  OCE: "oc1",
  KR: "kr",
  JP: "jp1",
  RU: "ru",
  TR: "tr1",
};

/** account-v1 is served by americas/asia/europe only — SEA regions use americas. */
function accountRouting(region: Region): string {
  const routing = REGION_ROUTING[region];
  return routing === "sea" ? "americas" : routing;
}

// ---------------------------------------------------------------------------
// Summoner + ranked data
// ---------------------------------------------------------------------------

export interface RiotSummonerData {
  puuid: string;
  summonerName: string;
  summonerLevel: number;
  iconUrl: string;

  soloRankTier: string;
  soloRankDivision?: string;
  soloGamesCount: number;
  soloLeaguePoints: number;
  soloWins: number;
  soloLosses: number;
  soloHotStreak: boolean;
  soloVeteran: boolean;
  soloFreshBlood: boolean;
  soloInactive: boolean;

  flexRankTier: string;
  flexRankDivision?: string;
  flexGamesCount: number;
  flexLeaguePoints: number;
  flexWins: number;
  flexLosses: number;
  flexHotStreak: boolean;
}

interface RiotAccount {
  puuid: string;
  gameName: string;
  tagLine: string;
}

interface RankedEntry {
  queueType: string;
  tier: string;
  rank: string;
  leaguePoints: number;
  wins: number;
  losses: number;
  hotStreak: boolean;
  veteran: boolean;
  freshBlood: boolean;
  inactive: boolean;
}

export function normalizeTier(tier?: string): RankTier {
  if (!tier) return "Unranked";
  const mapping: Record<string, RankTier> = {
    IRON: "Iron",
    BRONZE: "Bronze",
    SILVER: "Silver",
    GOLD: "Gold",
    PLATINUM: "Platinum",
    EMERALD: "Emerald",
    DIAMOND: "Diamond",
    MASTER: "Master",
    GRANDMASTER: "Grandmaster",
    CHALLENGER: "Challenger",
  };
  return mapping[tier.toUpperCase()] ?? "Unranked";
}

export function normalizeDivision(rank?: string): RankDivision | undefined {
  if (!rank) return undefined;
  const allowed: RankDivision[] = ["I", "II", "III", "IV"];
  return allowed.includes(rank as RankDivision) ? (rank as RankDivision) : undefined;
}

async function resolveAccount(summonerName: string, region: Region, puuid?: string): Promise<RiotAccount> {
  const routing = accountRouting(region);
  if (puuid) {
    try {
      return await riotJson<RiotAccount>(`https://${routing}.api.riotgames.com/riot/account/v1/accounts/by-puuid/${encodeURIComponent(puuid)}`);
    } catch (error) {
      // Fall back to the Riot ID lookup for anything but auth/network problems.
      const err = toRiotError(error);
      if (err.kind === "invalid-key" || err.kind === "network" || err.kind === "rate-limited") throw err;
    }
  }
  const [gameName, tagLineInput] = summonerName.split("#");
  const tagLine = (tagLineInput || region).trim();
  return riotJson<RiotAccount>(
    `https://${routing}.api.riotgames.com/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName.trim())}/${encodeURIComponent(tagLine)}`,
  );
}

/**
 * Fetches profile + ranked entries for an account. When a PUUID is known it is used
 * instead of the Riot ID so renames are followed automatically.
 */
export async function fetchSummonerData(summonerName: string, region: Region, puuid?: string): Promise<RiotSummonerData> {
  const platform = REGION_PLATFORM[region];
  const account = await resolveAccount(summonerName, region, puuid);

  const [summoner, ranked] = await Promise.all([
    riotJson<{ profileIconId: number; summonerLevel: number }>(
      `https://${platform}.api.riotgames.com/lol/summoner/v4/summoners/by-puuid/${account.puuid}`,
    ),
    riotJson<RankedEntry[]>(`https://${platform}.api.riotgames.com/lol/league/v4/entries/by-puuid/${account.puuid}`),
  ]);

  const solo = ranked.find((q) => q.queueType === "RANKED_SOLO_5x5");
  const flex = ranked.find((q) => q.queueType === "RANKED_FLEX_SR");

  return {
    puuid: account.puuid,
    summonerName: `${account.gameName}#${account.tagLine}`,
    summonerLevel: summoner.summonerLevel ?? 0,
    iconUrl: getProfileIconUrl(summoner.profileIconId),

    soloRankTier: solo?.tier ?? "Unranked",
    soloRankDivision: solo?.rank ?? undefined,
    soloGamesCount: solo ? (solo.wins ?? 0) + (solo.losses ?? 0) : 0,
    soloLeaguePoints: solo?.leaguePoints ?? 0,
    soloWins: solo?.wins ?? 0,
    soloLosses: solo?.losses ?? 0,
    soloHotStreak: !!solo?.hotStreak,
    soloVeteran: !!solo?.veteran,
    soloFreshBlood: !!solo?.freshBlood,
    soloInactive: !!solo?.inactive,

    flexRankTier: flex?.tier ?? "Unranked",
    flexRankDivision: flex?.rank ?? undefined,
    flexGamesCount: flex ? (flex.wins ?? 0) + (flex.losses ?? 0) : 0,
    flexLeaguePoints: flex?.leaguePoints ?? 0,
    flexWins: flex?.wins ?? 0,
    flexLosses: flex?.losses ?? 0,
    flexHotStreak: !!flex?.hotStreak,
  };
}

// ---------------------------------------------------------------------------
// Matches
// ---------------------------------------------------------------------------

const QUEUE_LABELS: Record<number, string> = {
  0: "Custom",
  400: "Normal draft",
  420: "Ranked solo",
  430: "Normal blind",
  440: "Ranked flex",
  450: "ARAM",
  480: "Swiftplay",
  490: "Quickplay",
  700: "Clash",
  720: "ARAM clash",
  830: "Co-op vs AI",
  840: "Co-op vs AI",
  850: "Co-op vs AI",
  870: "Co-op vs AI",
  880: "Co-op vs AI",
  890: "Co-op vs AI",
  900: "ARURF",
  1020: "One for all",
  1300: "Nexus blitz",
  1400: "Ultimate spellbook",
  1700: "Arena",
  1710: "Arena",
  1900: "URF",
  2000: "Tutorial",
  2010: "Tutorial",
  2020: "Tutorial",
};

const RANKED_QUEUES = new Set([420, 440]);

export function queueLabel(queueId: number, gameMode?: string): string {
  return QUEUE_LABELS[queueId] ?? (gameMode ? gameMode.charAt(0) + gameMode.slice(1).toLowerCase() : "Other");
}

function normalizeRole(position: string | undefined): Role {
  switch ((position || "").toUpperCase()) {
    case "TOP":
      return "TOP";
    case "JUNGLE":
      return "JUNGLE";
    case "MIDDLE":
    case "MID":
      return "MIDDLE";
    case "BOTTOM":
    case "BOT":
      return "BOTTOM";
    case "UTILITY":
    case "SUPPORT":
      return "UTILITY";
    default:
      return "UNKNOWN";
  }
}

type ChampionMap = Record<number, { name: string; id: string }>;

/* eslint-disable @typescript-eslint/no-explicit-any */
export function summarizeMatch(matchData: any, puuid: string, championMap: ChampionMap): MatchSummary | null {
  const info = matchData?.info;
  const participants: any[] = info?.participants ?? [];
  const me = participants.find((p) => p.puuid === puuid);
  if (!info || !me) return null;

  const team = participants.filter((p) => p.teamId === me.teamId);
  const teamKills = team.reduce((s, p) => s + (p.kills ?? 0), 0);
  const teamDamage = team.reduce((s, p) => s + (p.totalDamageDealtToChampions ?? 0), 0);

  // gameDuration is in seconds when gameEndTimestamp exists, milliseconds otherwise (older matches).
  const rawDuration: number = info.gameDuration ?? 0;
  const duration = info.gameEndTimestamp ? rawDuration : Math.round(rawDuration / 1000);
  const minutes = Math.max(1, duration / 60);

  const champ = championMap[me.championId];
  const cs = (me.totalMinionsKilled ?? 0) + (me.neutralMinionsKilled ?? 0);
  const kp =
    typeof me.challenges?.killParticipation === "number"
      ? me.challenges.killParticipation
      : teamKills > 0
        ? ((me.kills ?? 0) + (me.assists ?? 0)) / teamKills
        : 0;
  const damageShare =
    typeof me.challenges?.teamDamagePercentage === "number"
      ? me.challenges.teamDamagePercentage
      : teamDamage > 0
        ? (me.totalDamageDealtToChampions ?? 0) / teamDamage
        : 0;

  const teammates: MatchTeammate[] = team
    .filter((p) => p.puuid !== puuid)
    .map((p) => {
      const c = championMap[p.championId];
      const name = p.riotIdGameName ? `${p.riotIdGameName}#${p.riotIdTagline ?? ""}` : p.summonerName ?? "";
      return { name, championId: p.championId, champion: c?.name ?? p.championName ?? `Champion ${p.championId}` };
    });

  const queueId: number = info.queueId ?? 0;
  const createdAt: number = info.gameCreation ?? 0;

  return {
    matchId: matchData.metadata?.matchId ?? "",
    puuid,
    queueId,
    queueLabel: queueLabel(queueId, info.gameMode),
    gameMode: info.gameMode ?? "",
    ranked: RANKED_QUEUES.has(queueId),

    championId: me.championId,
    champion: champ?.name ?? me.championName ?? `Champion ${me.championId}`,
    championKey: champ?.id ?? me.championName ?? "",
    role: normalizeRole(me.teamPosition || me.individualPosition),

    win: !!me.win,
    remake: !!me.gameEndedInEarlySurrender || duration < 240,

    kills: me.kills ?? 0,
    deaths: me.deaths ?? 0,
    assists: me.assists ?? 0,
    cs,
    csPerMin: Math.round((cs / minutes) * 10) / 10,
    gold: me.goldEarned ?? 0,
    damage: me.totalDamageDealtToChampions ?? 0,
    damageTaken: me.totalDamageTaken ?? 0,
    visionScore: me.visionScore ?? 0,
    killParticipation: Math.max(0, Math.min(1, kp)),
    damageShare: Math.max(0, Math.min(1, damageShare)),
    largestMultiKill: me.largestMultiKill ?? 0,
    pentaKills: me.pentaKills ?? 0,
    quadraKills: me.quadraKills ?? 0,
    tripleKills: me.tripleKills ?? 0,
    firstBlood: !!me.firstBloodKill,

    duration,
    createdAt,
    endedAt: info.gameEndTimestamp ?? createdAt + duration * 1000,

    teammates,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export interface FetchStatsOptions {
  /** Number of recent matches to look at (default 20) */
  count?: number;
  /** Ignore the freshness TTL and refetch the match list */
  force?: boolean;
  onProgress?: (done: number, total: number) => void;
}

/**
 * Loads recent matches + mastery for an account. Match details are served from the
 * immutable match cache whenever possible, so a refresh only costs the match-id list
 * plus the matches played since the last visit.
 */
export async function fetchAccountStats(puuid: string, region: Region, options: FetchStatsOptions = {}): Promise<AccountStats> {
  const count = options.count ?? 20;
  const cached = statsCache.get(puuid);
  if (!options.force && isStatsFresh(cached)) {
    return cached!;
  }

  const routing = REGION_ROUTING[region];
  const platform = REGION_PLATFORM[region];
  const championMap = getChampionMap();

  let mastery: ChampionMastery[] = cached?.mastery ?? [];
  try {
    const masteryData = await riotJson<
      { championId: number; championLevel: number; championPoints: number; lastPlayTime?: number }[]
    >(`https://${platform}.api.riotgames.com/lol/champion-mastery/v4/champion-masteries/by-puuid/${puuid}/top?count=7`);
    mastery = masteryData.map((m) => {
      const champ = championMap[m.championId];
      return {
        championId: m.championId,
        championLevel: m.championLevel,
        championPoints: m.championPoints,
        championName: champ?.name ?? `Champion ${m.championId}`,
        championKey: champ?.id,
        championIcon: champ?.id ? getChampionIconUrl(champ.id) : undefined,
        lastPlayTime: m.lastPlayTime,
      };
    });
  } catch (error) {
    const err = toRiotError(error);
    if (err.kind === "invalid-key" || err.kind === "network") throw err;
    console.warn("[riot-api] Mastery unavailable:", err.message);
  }

  const matchIds = await riotJson<string[]>(
    `https://${routing}.api.riotgames.com/lol/match/v5/matches/by-puuid/${puuid}/ids?start=0&count=${count}`,
  );

  const missing = matchIds.filter((id) => !matchCache.has(id, puuid));
  let partial = false;
  let done = matchIds.length - missing.length;
  options.onProgress?.(done, matchIds.length);

  const BATCH = 4;
  for (let i = 0; i < missing.length && !partial; i += BATCH) {
    const batch = missing.slice(i, i + BATCH);
    const results = await Promise.all(
      batch.map(async (id) => {
        try {
          const data = await riotJson<unknown>(`https://${routing}.api.riotgames.com/lol/match/v5/matches/${id}`);
          const summary = summarizeMatch(data, puuid, championMap);
          if (summary) matchCache.set(summary);
          return "ok" as const;
        } catch (error) {
          const err = toRiotError(error);
          if (err.kind === "rate-limited" || err.kind === "invalid-key" || err.kind === "network") {
            partial = true;
            if (err.kind !== "rate-limited") throw err;
          }
          return "skip" as const;
        }
      }),
    );
    done += results.length;
    options.onProgress?.(Math.min(done, matchIds.length), matchIds.length);
  }

  const matches = matchIds.map((id) => matchCache.get(id, puuid)).filter((m): m is MatchSummary => !!m);
  return statsCache.set({ puuid, fetchedAt: Date.now(), matches, mastery, partial });
}

export function getCachedStats(puuid: string | undefined): AccountStats | undefined {
  return puuid ? statsCache.get(puuid) : undefined;
}
