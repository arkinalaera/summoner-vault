import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Account, RankSnapshot } from "@/types/account";
import type { AccountStats, ChampionMastery, MatchSummary } from "@/types/stats";
import type { LcuGameEnded, LcuRanked } from "@/types/lcu";
import { storage } from "@/lib/storage";
import { migrateToEncryptedStorage } from "@/lib/migrateStorage";
import {
  describeRiotError,
  fetchAccountStats,
  fetchSummonerData,
  getCachedStats,
  normalizeDivision,
  normalizeTier,
  toRiotError,
  type RiotSummonerData,
} from "@/lib/riot-api";
import { isStatsFresh, matchCache, statsCache } from "@/lib/stats-cache";
import { appendSnapshot } from "@/lib/rank-history";
import { decayFieldsFor } from "@/lib/decay";
import { lastPlayedAt as computeLastPlayed } from "@/lib/stats";
import { mergeAccounts } from "@/lib/backup";
import { notify, notifyDecayWarnings } from "@/lib/notifications";
import { getChampionIconUrl, getChampionMap } from "@/lib/ddragon";
import { canUseLcuFor, describeGameEnd, endOfGameToSummaries, findVaultAccount, lcuMatchToSummary, rankedToRiotData, soloLpChange, statsKey } from "@/lib/lcu";
import { describeRankChange, rankChange } from "@/lib/progress";
import { useLcu } from "@/state/lcu-context";
import { useClient } from "@/state/client-context";
import { useToast } from "@/hooks/use-toast";

export const SYNC_TTL_MS = 10 * 60 * 1000;
/** Delay before asking the Riot API for the authoritative data of a game captured from the client. */
const POST_GAME_RIOT_SYNC_MS = 90 * 1000;
const LOGIN_CONFIRM_WINDOW_MS = 4 * 60 * 1000;
/** The client needs a moment after sign-in before its lobby plugin accepts requests. */
const AUTOPILOT_LOGIN_DELAY_MS = 8 * 1000;

export type StatsStatus = "idle" | "loading" | "refreshing" | "ready" | "error";
export type DataSource = "riot" | "lcu";

export interface StatsState {
  status: StatsStatus;
  data?: AccountStats;
  error?: string;
  progress?: { done: number; total: number };
  /** where the current data came from */
  source?: DataSource;
}

export interface SyncProgress {
  done: number;
  total: number;
}

export interface SyncOptions {
  force?: boolean;
  quiet?: boolean;
  /** "auto" (default): Riot API first, League client as fallback */
  source?: "auto" | DataSource;
}

export interface LoadStatsOptions {
  force?: boolean;
  /** "auto" (default): Riot API first, League client as fallback */
  source?: "auto" | DataSource;
}

export interface AccountsContextValue {
  accounts: Account[];
  loaded: boolean;

  syncingIds: ReadonlySet<string>;
  isSyncingAll: boolean;
  syncProgress: SyncProgress | null;

  loginStatuses: Record<string, LoginStatusPayload | undefined>;
  statsById: Record<string, StatsState>;
  refreshingDecay: boolean;

  addAccount: (account: Account) => Promise<void>;
  updateAccount: (account: Account, options?: { silent?: boolean }) => Promise<void>;
  deleteAccount: (id: string) => Promise<void>;
  reorderAccounts: (sourceId: string, targetId: string) => void;
  importAccounts: (accounts: Account[]) => Promise<{ added: number; skipped: number }>;

  syncAccount: (id: string, options?: SyncOptions) => Promise<boolean>;
  syncAll: (options?: { force?: boolean }) => Promise<void>;
  loadStats: (id: string, options?: LoadStatsOptions) => Promise<void>;

  loginAccount: (account: Account) => Promise<void>;
  refreshConnectedDecay: () => Promise<void>;
}

const AccountsContext = createContext<AccountsContextValue | null>(null);

function lastSyncTime(account: Account): number {
  const iso = account.lastSyncedAt ?? account.updatedAt;
  const ms = iso ? new Date(iso).getTime() : 0;
  return Number.isNaN(ms) ? 0 : ms;
}

export function isSyncStale(account: Account, now = Date.now()): boolean {
  return now - lastSyncTime(account) > SYNC_TTL_MS;
}

/** Merges a Riot API response into an account, recording rank history. Pure. */
export function applyRiotData(account: Account, riot: RiotSummonerData, now: Date = new Date()): Account {
  const iso = now.toISOString();
  const soloTier = normalizeTier(riot.soloRankTier);
  const soloDivision = normalizeDivision(riot.soloRankDivision);
  const flexTier = normalizeTier(riot.flexRankTier);
  const flexDivision = normalizeDivision(riot.flexRankDivision);

  const soloSnapshot: RankSnapshot = {
    t: iso,
    tier: soloTier,
    division: soloDivision,
    lp: riot.soloLeaguePoints,
    wins: riot.soloWins,
    losses: riot.soloLosses,
  };
  const flexSnapshot: RankSnapshot = {
    t: iso,
    tier: flexTier,
    division: flexDivision,
    lp: riot.flexLeaguePoints,
    wins: riot.flexWins,
    losses: riot.flexLosses,
  };

  return {
    ...account,
    puuid: riot.puuid,
    summonerName: riot.summonerName,
    summonerLevel: riot.summonerLevel,
    iconUrl: riot.iconUrl,

    rankTier: soloTier,
    rankDivision: soloDivision,
    gamesCount: riot.soloGamesCount,
    leaguePoints: riot.soloLeaguePoints,
    wins: riot.soloWins,
    losses: riot.soloLosses,
    hotStreak: riot.soloHotStreak,
    veteran: riot.soloVeteran,
    freshBlood: riot.soloFreshBlood,
    inactive: riot.soloInactive,

    flexRankTier: flexTier,
    flexRankDivision: flexDivision,
    flexGamesCount: riot.flexGamesCount,
    flexLeaguePoints: riot.flexLeaguePoints,
    flexWins: riot.flexWins,
    flexLosses: riot.flexLosses,
    flexHotStreak: riot.flexHotStreak,

    rankHistory: soloTier === "Unranked" ? account.rankHistory : appendSnapshot(account.rankHistory, soloSnapshot),
    flexRankHistory: flexTier === "Unranked" ? account.flexRankHistory : appendSnapshot(account.flexRankHistory, flexSnapshot),

    lastSyncedAt: iso,
    lastSyncError: undefined,
    lastSyncSource: "riot",
    updatedAt: iso,
  };
}

/** Identity of the signed-in account as the client describes it, for `findVaultAccount`. */
function clientIdentity(payload: { puuid?: string; gameName?: string; tagLine?: string; summonerName?: string }): { puuid?: string; name?: string } {
  return {
    puuid: payload.puuid || undefined,
    name: payload.gameName ? `${payload.gameName}#${payload.tagLine ?? ""}` : payload.summonerName || undefined,
  };
}

/** Decay fields from a client ranked summary (exact instants when the client provides them). */
function decayFromRanked(ranked: LcuRanked, now = Date.now()) {
  return decayFieldsFor(
    { days: ranked.solo?.decayDays ?? -1, inMs: ranked.solo?.decayInMs },
    { days: ranked.flex?.decayDays ?? -1, inMs: ranked.flex?.decayInMs },
    now,
  );
}

/** A decay reading pushed over IPC by the League client layer. */
interface DecayReadingPayload {
  soloDecayDays: number;
  flexDecayDays: number;
  soloDecayInMs?: number;
  flexDecayInMs?: number;
  timestamp: string;
}

function formatDecayToast(solo: number, flex: number): string {
  const s = solo >= 0 ? `${solo} d` : "n/a";
  const f = flex >= 0 ? `${flex} d` : "n/a";
  return `Solo ${s} · Flex ${f}`;
}

/** Riot errors after which the League client is a sensible fallback (not "wrong Riot ID"). */
function riotErrorAllowsLcuFallback(error: unknown): boolean {
  const kind = toRiotError(error).kind;
  return kind !== "not-found";
}

export function AccountsProvider({ children }: { children: ReactNode }) {
  const { toast } = useToast();
  const lcu = useLcu();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [syncingIds, setSyncingIds] = useState<Set<string>>(new Set());
  const [isSyncingAll, setIsSyncingAll] = useState(false);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [loginStatuses, setLoginStatuses] = useState<Record<string, LoginStatusPayload | undefined>>({});
  const [statsById, setStatsById] = useState<Record<string, StatsState>>({});
  const [refreshingDecay, setRefreshingDecay] = useState(false);

  const accountsRef = useRef<Account[]>([]);
  accountsRef.current = accounts;
  const statsInFlight = useRef<Set<string>>(new Set());
  const syncInFlight = useRef<Set<string>>(new Set());
  const lcuRef = useRef(lcu);
  lcuRef.current = lcu;
  const client = useClient();
  const clientRef = useRef(client);
  clientRef.current = client;
  const pendingLoginRef = useRef<{ accountId: string; since: number } | null>(null);

  const api = typeof window !== "undefined" ? window.api : undefined;

  // ---------------------------------------------------------------- helpers
  const replaceAccount = useCallback((updated: Account) => {
    setAccounts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
  }, []);

  const markSyncing = useCallback((id: string, on: boolean) => {
    setSyncingIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const setStats = useCallback((id: string, updater: (prev: StatsState) => StatsState) => {
    setStatsById((prev) => ({ ...prev, [id]: updater(prev[id] ?? { status: "idle" }) }));
  }, []);

  /** Can the League client serve data for this account right now (connected, same region)? */
  const lcuUsableFor = useCallback((account: Account) => {
    const { status, isConnected } = lcuRef.current;
    return !!api?.lcuGetRankedStats && isConnected && canUseLcuFor(account, status.region);
  }, [api]);

  // ---------------------------------------------------------------- sync
  /**
   * The client's own id for an account. The client and the Riot API use different PUUID spaces,
   * so a Riot PUUID handed to the client is answered with a 400 — it has to be resolved here.
   */
  const resolveClientPuuid = useCallback(
    async (account: Account): Promise<string | null> => {
      if (account.lcuPuuid) return account.lcuPuuid;
      const summoner = lcuRef.current.status.summoner;
      if (summoner && findVaultAccount([account], { puuid: summoner.puuid, name: summoner.riotId })) return summoner.puuid;
      if (!api?.lcuLookupSummoner) return null;
      const [gameName, tagLine = ""] = account.summonerName.split("#");
      const lookup = await api.lcuLookupSummoner({ gameName: gameName.trim(), tagLine: tagLine.trim() });
      return lookup.summoner?.puuid ?? null;
    },
    [api],
  );

  /** Rank, level and icon from the League client. Returns null when the client cannot help. */
  const syncFromClient = useCallback(
    async (account: Account): Promise<Account | null> => {
      if (!api?.lcuGetRankedStats || !lcuUsableFor(account)) return null;
      const puuid = await resolveClientPuuid(account);
      if (!puuid) return null;
      const result = await api.lcuGetRankedStats({ puuid });
      if (!result.summoner) return null;
      const latest = accountsRef.current.find((a) => a.id === account.id) ?? account;
      const merged = applyRiotData(latest, rankedToRiotData(result.summoner, result.ranked));
      // rankedToRiotData carries the client's id: keep it apart from the Riot one.
      const updated: Account = { ...merged, puuid: latest.puuid, lcuPuuid: puuid, lastSyncSource: "lcu" };
      if (result.ranked) Object.assign(updated, decayFromRanked(result.ranked));
      return updated;
    },
    [api, lcuUsableFor, resolveClientPuuid],
  );

  /** A division or tier crossed since the previous observation is worth a toast (and a notification when results notify). */
  const announceRankChanges = useCallback(
    (before: Account, after: Account) => {
      for (const change of rankChange(before, after)) {
        const text = describeRankChange(change, after);
        toast({ title: text.title, description: text.description });
        if (lcuRef.current.settings.notifyGameEnd) notify(text.title, text.description, `rank-${after.id}-${change.queue}-${after.updatedAt}`);
      }
    },
    [toast],
  );

  const syncAccount = useCallback(
    async (id: string, options: SyncOptions = {}): Promise<boolean> => {
      const account = accountsRef.current.find((a) => a.id === id);
      if (!account) return false;
      if (!options.force && !isSyncStale(account)) return true;
      if (syncInFlight.current.has(id)) return true;
      const source = options.source ?? "auto";

      syncInFlight.current.add(id);
      markSyncing(id, true);
      try {
        if (source === "lcu") {
          const fromClient = await syncFromClient(account);
          if (!fromClient) throw new Error("The League client cannot sync this account: open it, sign in on the same region and try again.");
          const previous = accountsRef.current.find((a) => a.id === id) ?? account;
          await storage.updateAccount(fromClient);
          replaceAccount(fromClient);
          announceRankChanges(previous, fromClient);
          if (!options.quiet) toast({ title: "Synced from the League client", description: `${fromClient.summonerName} — rank and level read from the client.` });
          return true;
        }
        const riot = await fetchSummonerData(account.summonerName, account.region, account.puuid);
        const latest = accountsRef.current.find((a) => a.id === id) ?? account;
        const updated = applyRiotData(latest, riot);
        await storage.updateAccount(updated);
        replaceAccount(updated);
        announceRankChanges(latest, updated);
        return true;
      } catch (error) {
        // The League client knows this account's rank when it runs on the same region
        if (source === "auto" && riotErrorAllowsLcuFallback(error)) {
          try {
            const fromClient = await syncFromClient(account);
            if (fromClient) {
              const previous = accountsRef.current.find((a) => a.id === id) ?? account;
              await storage.updateAccount(fromClient);
              replaceAccount(fromClient);
              announceRankChanges(previous, fromClient);
              return true;
            }
          } catch (fallbackError) {
            console.warn("[accounts] League client fallback failed:", fallbackError);
          }
        }
        const description = source === "lcu" && error instanceof Error ? { title: "Client sync failed", description: error.message } : describeRiotError(error);
        const latest = accountsRef.current.find((a) => a.id === id) ?? account;
        const failed: Account = { ...latest, lastSyncError: description.description };
        await storage.updateAccount(failed);
        replaceAccount(failed);
        if (!options.quiet) {
          toast({ title: `${description.title} — ${account.summonerName}`, description: description.description, variant: "destructive" });
        }
        return false;
      } finally {
        syncInFlight.current.delete(id);
        markSyncing(id, false);
      }
    },
    [announceRankChanges, markSyncing, replaceAccount, syncFromClient, toast],
  );

  const syncAll = useCallback(
    async (options: { force?: boolean } = {}) => {
      const targets = accountsRef.current.filter((a) => options.force || isSyncStale(a));
      if (targets.length === 0) {
        if (options.force) toast({ title: "Nothing to sync", description: "Add an account first." });
        return;
      }
      setIsSyncingAll(true);
      setSyncProgress({ done: 0, total: targets.length });
      let failures = 0;
      let done = 0;
      for (const account of targets) {
        const ok = await syncAccount(account.id, { force: true, quiet: true });
        if (!ok) failures++;
        done++;
        setSyncProgress({ done, total: targets.length });
      }
      setIsSyncingAll(false);
      setSyncProgress(null);
      notifyDecayWarnings(accountsRef.current);
      if (options.force) {
        if (failures === 0) {
          const viaClient = targets.filter((t) => accountsRef.current.find((a) => a.id === t.id)?.lastSyncSource === "lcu").length;
          toast({
            title: "Accounts synced",
            description: `${targets.length} account${targets.length === 1 ? "" : "s"} updated${viaClient > 0 ? ` (${viaClient} from the League client)` : " from the Riot API"}.`,
          });
        } else {
          const first = accountsRef.current.find((a) => a.lastSyncError)?.lastSyncError;
          toast({
            title: `${failures} of ${targets.length} accounts failed to sync`,
            description: first ?? "Open an account to see the reason.",
            variant: "destructive",
          });
        }
      }
    },
    [syncAccount, toast],
  );

  // ---------------------------------------------------------------- initial load
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await migrateToEncryptedStorage();
      } catch (error) {
        console.error("Migration failed:", error);
      }
      const local = await storage.getAccounts();
      if (cancelled) return;
      setAccounts(local);
      accountsRef.current = local;
      setLoaded(true);
      notifyDecayWarnings(local);
      if (local.some((a) => isSyncStale(a))) {
        // Background sync of stale accounts, progressive UI updates
        void syncAll();
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------------------------------------------------------- CRUD
  const addAccount = useCallback(
    async (account: Account) => {
      let toSave = account;
      markSyncing(account.id, true);
      try {
        const riot = await fetchSummonerData(account.summonerName, account.region, account.puuid);
        toSave = applyRiotData(account, riot);
        await storage.addAccount(toSave);
        setAccounts((prev) => [...prev, toSave]);
        toast({ title: "Account added", description: `${toSave.summonerName} is in your vault and synced.` });
      } catch (error) {
        const description = describeRiotError(error);
        let fromClient: Account | null = null;
        if (riotErrorAllowsLcuFallback(error)) {
          try {
            fromClient = await syncFromClient(account);
          } catch (fallbackError) {
            console.warn("[accounts] League client fallback failed:", fallbackError);
          }
        }
        toSave = fromClient ?? { ...account, lastSyncError: description.description };
        await storage.addAccount(toSave);
        setAccounts((prev) => [...prev, toSave]);
        if (fromClient) {
          toast({ title: "Account added", description: `${toSave.summonerName} was synced from the League client (the Riot API is unavailable: ${description.description})` });
        } else {
          toast({
            title: "Account added, sync failed",
            description: `${description.description} You can retry from the account row.`,
            variant: "destructive",
          });
        }
      } finally {
        markSyncing(account.id, false);
      }
    },
    [markSyncing, syncFromClient, toast],
  );

  const updateAccount = useCallback(
    async (account: Account, options: { silent?: boolean } = {}) => {
      await storage.updateAccount(account);
      replaceAccount(account);
      if (!options.silent) toast({ title: "Changes saved", description: `${account.summonerName} was updated.` });
    },
    [replaceAccount, toast],
  );

  const deleteAccount = useCallback(
    async (id: string) => {
      const account = accountsRef.current.find((a) => a.id === id);
      await storage.deleteAccount(id);
      if (account?.puuid) statsCache.remove(account.puuid);
      setAccounts((prev) => prev.filter((a) => a.id !== id));
      setStatsById((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      toast({ title: "Account removed", description: account ? `${account.summonerName} was removed from your vault.` : undefined });
    },
    [toast],
  );

  const saveOrderDebounced = useMemo(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    return (next: Account[]) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void storage.saveAccounts(next);
      }, 400);
    };
  }, []);

  const reorderAccounts = useCallback(
    (sourceId: string, targetId: string) => {
      if (sourceId === targetId) return;
      setAccounts((prev) => {
        const from = prev.findIndex((a) => a.id === sourceId);
        const to = prev.findIndex((a) => a.id === targetId);
        if (from === -1 || to === -1) return prev;
        const next = [...prev];
        const [moved] = next.splice(from, 1);
        next.splice(to, 0, moved);
        saveOrderDebounced(next);
        return next;
      });
    },
    [saveOrderDebounced],
  );

  const importAccounts = useCallback(
    async (imported: Account[]) => {
      const result = mergeAccounts(accountsRef.current, imported);
      if (result.added > 0) {
        await storage.saveAccounts(result.merged);
        setAccounts(result.merged);
        accountsRef.current = result.merged;
        void syncAll();
      }
      return { added: result.added, skipped: result.skipped };
    },
    [syncAll],
  );

  // ---------------------------------------------------------------- stats
  /** Recent games (custom games included) and top mastery straight from the League client. */
  const loadStatsFromClient = useCallback(
    async (account: Account): Promise<AccountStats> => {
      if (!api?.lcuGetMatchHistory) throw new Error("The League client bridge is unavailable.");
      if (!lcuUsableFor(account)) throw new Error("Open the League client and sign in on the same region to load games from it.");
      const clientPuuid = await resolveClientPuuid(account);
      if (!clientPuuid) throw new Error("The League client does not know this Riot ID: sign in on the same region and try again.");
      const key = statsKey(account);
      const championMap = getChampionMap();
      const history = await api.lcuGetMatchHistory({ puuid: clientPuuid, count: 20 });
      // Matches come back under the client's id; re-key them so they sit with the Riot API's.
      const matches = history.games
        .map((g) => lcuMatchToSummary(g, clientPuuid, championMap))
        .filter((m): m is MatchSummary => !!m)
        .map((m) => (m.puuid === key ? m : { ...m, puuid: key }));
      let mastery: ChampionMastery[] = statsCache.get(key)?.mastery ?? [];
      try {
        const top = await api.lcuGetMastery({ puuid: clientPuuid, count: 7 });
        mastery = top.map((m) => {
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
        console.warn("[accounts] mastery from client unavailable:", error);
      }
      return statsCache.set({ puuid: key, fetchedAt: Date.now(), matches, mastery, partial: false });
    },
    [api, lcuUsableFor, resolveClientPuuid],
  );

  const loadStats = useCallback(
    async (id: string, options: LoadStatsOptions = {}) => {
      let account = accountsRef.current.find((a) => a.id === id);
      if (!account) return;
      if (statsInFlight.current.has(id)) return;
      const source = options.source ?? "auto";

      // Only the Riot API path needs a Riot PUUID; the client resolves its own id.
      if (!account.puuid && source !== "lcu") {
        setStats(id, (prev) => ({ ...prev, status: prev.data ? "refreshing" : "loading" }));
        const ok = await syncAccount(id, { force: true, quiet: true });
        const refreshed = accountsRef.current.find((a) => a.id === id);
        if (!ok || !refreshed?.puuid) {
          setStats(id, (prev) => ({
            ...prev,
            status: "error",
            error: refreshed?.lastSyncError ?? "Sync this account first to load its statistics.",
          }));
          return;
        }
        account = refreshed;
      }

      const target = account;
      const key = statsKey(target);
      const cached = getCachedStats(key);
      if (cached) {
        setStats(id, (prev) => ({ ...prev, status: "ready", data: cached }));
        if (!options.force && isStatsFresh(cached)) return;
      }

      statsInFlight.current.add(id);
      setStats(id, (prev) => ({ ...prev, status: prev.data ? "refreshing" : "loading", error: undefined, progress: undefined }));
      try {
        if (source === "lcu") {
          const data = await loadStatsFromClient(target);
          setStats(id, () => ({ status: "ready", data, source: "lcu" }));
        } else {
          const riotPuuid = target.puuid;
          if (!riotPuuid) throw new Error("Sync this account first to load its statistics.");
          let data: AccountStats;
          let dataSource: DataSource = "riot";
          try {
            data = await fetchAccountStats(riotPuuid, target.region, {
              force: true,
              onProgress: (done, total) => setStats(id, (prev) => ({ ...prev, progress: { done, total } })),
            });
          } catch (error) {
            if (source !== "auto" || !riotErrorAllowsLcuFallback(error) || !lcuUsableFor(target)) throw error;
            data = await loadStatsFromClient(target);
            dataSource = "lcu";
          }
          setStats(id, () => ({ status: "ready", data, source: dataSource }));
        }
        const data = getCachedStats(key);
        const played = data ? computeLastPlayed(data.matches) : null;
        const latest = accountsRef.current.find((a) => a.id === id);
        if (played && latest && latest.lastPlayedAt !== new Date(played).toISOString()) {
          const withPlayed = { ...latest, lastPlayedAt: new Date(played).toISOString() };
          await storage.updateAccount(withPlayed);
          replaceAccount(withPlayed);
        }
      } catch (error) {
        const description = source === "lcu" && error instanceof Error && !(error as { name?: string }).name?.startsWith("Riot") ? { description: error.message } : describeRiotError(error);
        setStats(id, (prev) => ({ ...prev, status: prev.data ? "ready" : "error", error: description.description, progress: undefined }));
      } finally {
        statsInFlight.current.delete(id);
      }
    },
    [loadStatsFromClient, lcuUsableFor, replaceAccount, setStats, syncAccount],
  );

  // ---------------------------------------------------------------- login & decay
  const applyDecay = useCallback(
    async (account: Account, reading: DecayReadingPayload) => {
      const at = Date.parse(reading.timestamp);
      const updated: Account = {
        ...account,
        ...decayFieldsFor(
          { days: reading.soloDecayDays, inMs: reading.soloDecayInMs },
          { days: reading.flexDecayDays, inMs: reading.flexDecayInMs },
          Number.isNaN(at) ? Date.now() : at,
        ),
      };
      await storage.updateAccount(updated);
      replaceAccount(updated);
      return updated;
    },
    [replaceAccount],
  );

  useEffect(() => {
    if (!api?.onLoginStatus) return;
    const unsubscribe = api.onLoginStatus(async (payload) => {
      setLoginStatuses((prev) => ({ ...prev, [payload.accountId]: payload }));
      if (payload.kind === "error") {
        pendingLoginRef.current = null;
        toast({ title: "Connection failed", description: payload.message ?? "An error occurred during login.", variant: "destructive" });
      } else if (payload.kind === "success") {
        toast({ title: "Credentials sent", description: payload.message ?? "Check the League client to confirm the login." });
        setTimeout(() => {
          setLoginStatuses((prev) => {
            // Keep a later "signed in" confirmation on screen
            if (prev[payload.accountId]?.step === "signed-in") return prev;
            const next = { ...prev };
            delete next[payload.accountId];
            return next;
          });
        }, 8000);

        // Fetch decay once the client has settled (kept for clients without the event bridge)
        setTimeout(async () => {
          try {
            if (!api.getDecayInfo) return;
            const decay = await api.getDecayInfo();
            const account = accountsRef.current.find((a) => a.id === payload.accountId);
            if (!account) return;
            await applyDecay(account, decay);
          } catch (error) {
            console.debug("Decay info not available yet:", error);
          }
        }, 5000);
      }
    });
    return () => {
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, [api, applyDecay, toast]);

  useEffect(() => {
    if (!api?.onDecayUpdate) return;
    const unsubscribe = api.onDecayUpdate(async (payload) => {
      if (!payload) return;
      const account = findVaultAccount(accountsRef.current, clientIdentity(payload));
      if (!account) return;
      await applyDecay(account, payload);
      toast({ title: "Decay updated", description: `${account.summonerName} — ${formatDecayToast(payload.soloDecayDays, payload.flexDecayDays)}` });
    });
    return () => {
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, [api, applyDecay, toast]);

  // Confirm a one-click login against the account the client actually signed in with
  const connectedPuuid = lcu.status.loggedIn ? lcu.status.summoner?.puuid : undefined;
  useEffect(() => {
    const pending = pendingLoginRef.current;
    if (!pending || !connectedPuuid) return;
    if (Date.now() - pending.since > LOGIN_CONFIRM_WINDOW_MS) {
      pendingLoginRef.current = null;
      return;
    }
    const summoner = lcuRef.current.status.summoner;
    const account = accountsRef.current.find((a) => a.id === pending.accountId);
    if (!summoner || !account) {
      pendingLoginRef.current = null;
      return;
    }
    pendingLoginRef.current = null;
    const matches = findVaultAccount([account], { puuid: summoner.puuid, name: summoner.riotId })?.id === account.id;
    if (matches) {
      setLoginStatuses((prev) => ({ ...prev, [account.id]: { accountId: account.id, step: "signed-in", kind: "success", message: `Signed in as ${summoner.riotId}.` } }));
      setTimeout(() => {
        setLoginStatuses((prev) => {
          const next = { ...prev };
          delete next[account.id];
          return next;
        });
      }, 10000);
      toast({ title: "Signed in", description: `${account.summonerName} is signed in to the League client.` });
      if (!account.lcuPuuid) {
        // The client's id, kept apart from the Riot API's — they are different identifiers.
        const withClientId = { ...account, lcuPuuid: summoner.puuid };
        void storage.updateAccount(withClientId).then(() => replaceAccount(withClientId));
      }
      void syncAccount(account.id, { force: true, quiet: true });
      // Automations that follow a confirmed login: the account's chat status, then the queue
      const desktop = clientRef.current;
      if (account.preferredAvailability) void desktop.setAvailability(account.preferredAvailability);
      if (desktop.autopilot.settings.queueAfterLogin) {
        toast({ title: "Autopilot", description: "The queue starts once the client has settled." });
        setTimeout(() => void clientRef.current.startAutopilot(), AUTOPILOT_LOGIN_DELAY_MS);
      }
    } else {
      toast({ title: "Different account signed in", description: `The client signed in as ${summoner.riotId}, not ${account.summonerName}.`, variant: "destructive" });
    }
  }, [connectedPuuid, replaceAccount, syncAccount, toast]);

  // ---------------------------------------------------------------- games captured from the client
  useEffect(() => {
    if (!api?.onLcuGameEnded) return;
    const unsubscribe = api.onLcuGameEnded(async (payload: LcuGameEnded) => {
      if (!payload?.eog?.gameId) return;
      const vault = accountsRef.current;
      const accountFor = new Map<string, Account>();
      for (const team of payload.eog.teams) {
        for (const player of team.players) {
          if (player.isBot || !player.puuid) continue;
          const account = findVaultAccount(vault, { puuid: player.puuid, name: player.name });
          if (account) accountFor.set(player.puuid, account);
        }
      }
      if (accountFor.size === 0) return;

      const summaries = endOfGameToSummaries(payload, new Set(accountFor.keys()), getChampionMap());
      const localPuuid = payload.localPuuid || payload.eog.localPuuid;
      const now = new Date().toISOString();
      const saved: { account: Account; summary: MatchSummary; lpChange: number | null; isLocal: boolean }[] = [];
      for (const raw of summaries) {
        const account = accountFor.get(raw.puuid);
        if (!account) continue;
        const isLocal = raw.puuid === localPuuid;
        // The client identifies players by its own PUUID: re-key to where this account's stats live.
        const key = statsKey(account);
        const summary = raw.puuid === key ? raw : { ...raw, puuid: key };
        const previous = statsCache.get(key);
        matchCache.set(summary);
        // Keep the previous freshness so the Riot API still refreshes (authoritative data) later
        statsCache.set({ puuid: key, fetchedAt: previous?.fetchedAt ?? 0, matches: [summary], mastery: previous?.mastery ?? [], partial: previous?.partial });

        const latest = accountsRef.current.find((a) => a.id === account.id) ?? account;
        let updated: Account = { ...latest, lcuPuuid: latest.lcuPuuid ?? raw.puuid, lastPlayedAt: new Date(summary.endedAt).toISOString(), updatedAt: now };
        let lpChange: number | null = null;
        const summoner = lcuRef.current.status.summoner;
        if (isLocal && payload.ranked && summoner && summoner.puuid === raw.puuid) {
          lpChange = soloLpChange(latest, payload.ranked);
          const merged = applyRiotData(updated, rankedToRiotData(summoner, payload.ranked));
          // rankedToRiotData carries the client's id: never let it overwrite the Riot one.
          updated = { ...merged, puuid: latest.puuid, lcuPuuid: raw.puuid, lastSyncSource: "lcu" };
          Object.assign(updated, decayFromRanked(payload.ranked, Date.parse(now) || Date.now()));
        }
        await storage.updateAccount(updated);
        replaceAccount(updated);
        announceRankChanges(latest, updated);
        setStatsById((prev) => {
          const current = prev[account.id];
          if (!current?.data) return prev;
          return { ...prev, [account.id]: { ...current, data: statsCache.get(key) ?? current.data } };
        });

        saved.push({ account, summary, lpChange, isLocal });

        // Riot's data becomes authoritative once the match is indexed
        setTimeout(() => {
          void syncAccount(account.id, { force: true, quiet: true });
        }, POST_GAME_RIOT_SYNC_MS);
      }
      if (saved.length === 0) return;

      // One notification per game: the signed-in account first, then the other vault accounts that played
      const primary = saved.find((s) => s.isLocal) ?? saved[0];
      const others = saved.filter((s) => s !== primary).map((s) => s.account.summonerName);
      const text = describeGameEnd(primary.summary, primary.lpChange);
      const description = `${primary.account.summonerName} · ${text.description}${others.length > 0 ? ` · also saved for ${others.join(", ")}` : ""}`;
      toast({ title: text.title, description });
      if (lcuRef.current.settings.notifyGameEnd) notify(text.title, description, `game-${primary.summary.matchId}`);
    });
    return () => {
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, [announceRankChanges, api, replaceAccount, syncAccount, toast]);

  const loginAccount = useCallback(
    async (account: Account) => {
      if (!api?.loginAccount) {
        toast({ title: "Desktop app required", description: "One-click login only works in the desktop app.", variant: "destructive" });
        return;
      }
      setLoginStatuses((prev) => ({
        ...prev,
        [account.id]: { accountId: account.id, step: "renderer-start", kind: "info", message: "Starting…" },
      }));
      pendingLoginRef.current = { accountId: account.id, since: Date.now() };
      try {
        await api.loginAccount({ accountId: account.id, login: account.login, password: account.password, region: account.region });
      } catch (error) {
        pendingLoginRef.current = null;
        const message = error instanceof Error ? error.message : "An unknown error occurred.";
        setLoginStatuses((prev) => ({ ...prev, [account.id]: { accountId: account.id, step: "renderer-error", kind: "error", message } }));
        toast({ title: "Connection failed", description: message, variant: "destructive" });
      }
    },
    [api, toast],
  );

  // "Connect" from the tray menu: the main process only knows the account id
  useEffect(() => {
    if (!api?.onTrayLogin) return;
    const unsubscribe = api.onTrayLogin((payload) => {
      const account = accountsRef.current.find((a) => a.id === payload?.accountId);
      if (!account) {
        toast({ title: "Account not found", description: "The vault changed since the tray menu was built.", variant: "destructive" });
        return;
      }
      void loginAccount(account);
    });
    return () => {
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, [api, loginAccount, toast]);

  const refreshConnectedDecay = useCallback(async () => {
    if (!api?.getDecayInfoWithSummoner) {
      toast({ title: "Feature unavailable", description: "Decay lookup needs the desktop app.", variant: "destructive" });
      return;
    }
    setRefreshingDecay(true);
    try {
      const info = await api.getDecayInfoWithSummoner();
      const account = findVaultAccount(accountsRef.current, clientIdentity(info));
      if (!account) {
        toast({
          title: "Connected account not in vault",
          description: `${info.gameName || info.summonerName || "The signed-in account"} is not one of your accounts.`,
          variant: "destructive",
        });
        return;
      }
      await applyDecay(account, info);
      toast({ title: "Decay updated", description: `${account.summonerName} — ${formatDecayToast(info.soloDecayDays, info.flexDecayDays)}` });
    } catch (error) {
      toast({
        title: "Decay not updated",
        description: error instanceof Error ? error.message : "Make sure the League client is open and signed in.",
        variant: "destructive",
      });
    } finally {
      setRefreshingDecay(false);
    }
  }, [api, applyDecay, toast]);

  const value = useMemo<AccountsContextValue>(
    () => ({
      accounts,
      loaded,
      syncingIds,
      isSyncingAll,
      syncProgress,
      loginStatuses,
      statsById,
      refreshingDecay,
      addAccount,
      updateAccount,
      deleteAccount,
      reorderAccounts,
      importAccounts,
      syncAccount,
      syncAll,
      loadStats,
      loginAccount,
      refreshConnectedDecay,
    }),
    [
      accounts,
      loaded,
      syncingIds,
      isSyncingAll,
      syncProgress,
      loginStatuses,
      statsById,
      refreshingDecay,
      addAccount,
      updateAccount,
      deleteAccount,
      reorderAccounts,
      importAccounts,
      syncAccount,
      syncAll,
      loadStats,
      loginAccount,
      refreshConnectedDecay,
    ],
  );

  return <AccountsContext.Provider value={value}>{children}</AccountsContext.Provider>;
}

export function useAccounts(): AccountsContextValue {
  const ctx = useContext(AccountsContext);
  if (!ctx) throw new Error("useAccounts must be used inside <AccountsProvider>");
  return ctx;
}
