import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Account, RankSnapshot } from "@/types/account";
import type { AccountStats } from "@/types/stats";
import { storage } from "@/lib/storage";
import { migrateToEncryptedStorage } from "@/lib/migrateStorage";
import {
  describeRiotError,
  fetchAccountStats,
  fetchSummonerData,
  getCachedStats,
  normalizeDivision,
  normalizeTier,
  type RiotSummonerData,
} from "@/lib/riot-api";
import { isStatsFresh, statsCache } from "@/lib/stats-cache";
import { appendSnapshot } from "@/lib/rank-history";
import { lastPlayedAt as computeLastPlayed } from "@/lib/stats";
import { mergeAccounts } from "@/lib/backup";
import { notifyDecayWarnings } from "@/lib/notifications";
import { useToast } from "@/hooks/use-toast";

export const SYNC_TTL_MS = 10 * 60 * 1000;

export type StatsStatus = "idle" | "loading" | "refreshing" | "ready" | "error";

export interface StatsState {
  status: StatsStatus;
  data?: AccountStats;
  error?: string;
  progress?: { done: number; total: number };
}

export interface SyncProgress {
  done: number;
  total: number;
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

  syncAccount: (id: string, options?: { force?: boolean; quiet?: boolean }) => Promise<boolean>;
  syncAll: (options?: { force?: boolean }) => Promise<void>;
  loadStats: (id: string, options?: { force?: boolean }) => Promise<void>;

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
    updatedAt: iso,
  };
}

function matchesConnected(account: Account, payload: { puuid?: string; gameName?: string; tagLine?: string; summonerName?: string }): boolean {
  if (payload.puuid && account.puuid) return account.puuid === payload.puuid;
  const name = account.summonerName.toLowerCase();
  const riotId = payload.gameName ? `${payload.gameName}#${payload.tagLine ?? ""}`.toLowerCase() : "";
  return (
    (!!riotId && name === riotId) ||
    (!!payload.gameName && name === payload.gameName.toLowerCase()) ||
    (!!payload.summonerName && name === payload.summonerName.toLowerCase())
  );
}

function formatDecayToast(solo: number, flex: number): string {
  const s = solo >= 0 ? `${solo} d` : "n/a";
  const f = flex >= 0 ? `${flex} d` : "n/a";
  return `Solo ${s} · Flex ${f}`;
}

export function AccountsProvider({ children }: { children: ReactNode }) {
  const { toast } = useToast();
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

  // ---------------------------------------------------------------- sync
  const syncAccount = useCallback(
    async (id: string, options: { force?: boolean; quiet?: boolean } = {}): Promise<boolean> => {
      const account = accountsRef.current.find((a) => a.id === id);
      if (!account) return false;
      if (!options.force && !isSyncStale(account)) return true;
      if (syncInFlight.current.has(id)) return true;

      syncInFlight.current.add(id);
      markSyncing(id, true);
      try {
        const riot = await fetchSummonerData(account.summonerName, account.region, account.puuid);
        const latest = accountsRef.current.find((a) => a.id === id) ?? account;
        const updated = applyRiotData(latest, riot);
        await storage.updateAccount(updated);
        replaceAccount(updated);
        return true;
      } catch (error) {
        const description = describeRiotError(error);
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
    [markSyncing, replaceAccount, toast],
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
          toast({ title: "Accounts synced", description: `${targets.length} account${targets.length === 1 ? "" : "s"} updated from the Riot API.` });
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
        const riot = await fetchSummonerData(account.summonerName, account.region);
        toSave = applyRiotData(account, riot);
        await storage.addAccount(toSave);
        setAccounts((prev) => [...prev, toSave]);
        toast({ title: "Account added", description: `${toSave.summonerName} is in your vault and synced.` });
      } catch (error) {
        const description = describeRiotError(error);
        toSave = { ...account, lastSyncError: description.description };
        await storage.addAccount(toSave);
        setAccounts((prev) => [...prev, toSave]);
        toast({
          title: "Account added, sync failed",
          description: `${description.description} You can retry from the account row.`,
          variant: "destructive",
        });
      } finally {
        markSyncing(account.id, false);
      }
    },
    [markSyncing, toast],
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
  const loadStats = useCallback(
    async (id: string, options: { force?: boolean } = {}) => {
      let account = accountsRef.current.find((a) => a.id === id);
      if (!account) return;
      if (statsInFlight.current.has(id)) return;

      if (!account.puuid) {
        setStats(id, (prev) => ({ ...prev, status: prev.data ? "refreshing" : "loading" }));
        const ok = await syncAccount(id, { force: true, quiet: true });
        account = accountsRef.current.find((a) => a.id === id);
        if (!ok || !account?.puuid) {
          setStats(id, (prev) => ({
            ...prev,
            status: "error",
            error: account?.lastSyncError ?? "Sync this account first to load its statistics.",
          }));
          return;
        }
      }

      const puuid = account.puuid;
      const cached = getCachedStats(puuid);
      if (cached) {
        setStats(id, () => ({ status: "ready", data: cached }));
        if (!options.force && isStatsFresh(cached)) return;
      }

      statsInFlight.current.add(id);
      setStats(id, (prev) => ({ ...prev, status: prev.data ? "refreshing" : "loading", error: undefined, progress: undefined }));
      try {
        const data = await fetchAccountStats(puuid, account.region, {
          force: true,
          onProgress: (done, total) => setStats(id, (prev) => ({ ...prev, progress: { done, total } })),
        });
        setStats(id, () => ({ status: "ready", data }));
        const played = computeLastPlayed(data.matches);
        const latest = accountsRef.current.find((a) => a.id === id);
        if (played && latest && latest.lastPlayedAt !== new Date(played).toISOString()) {
          const withPlayed = { ...latest, lastPlayedAt: new Date(played).toISOString() };
          await storage.updateAccount(withPlayed);
          replaceAccount(withPlayed);
        }
      } catch (error) {
        const description = describeRiotError(error);
        setStats(id, (prev) => ({ ...prev, status: prev.data ? "ready" : "error", error: description.description, progress: undefined }));
      } finally {
        statsInFlight.current.delete(id);
      }
    },
    [replaceAccount, setStats, syncAccount],
  );

  // ---------------------------------------------------------------- login & decay
  const applyDecay = useCallback(
    async (account: Account, solo: number, flex: number, timestamp: string) => {
      const updated: Account = {
        ...account,
        soloDecayDays: solo >= 0 ? solo : undefined,
        flexDecayDays: flex >= 0 ? flex : undefined,
        decayLastUpdated: timestamp,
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
        toast({ title: "Connection failed", description: payload.message ?? "An error occurred during login.", variant: "destructive" });
      } else if (payload.kind === "success") {
        toast({ title: "Credentials sent", description: payload.message ?? "Check the League client to confirm the login." });
        setTimeout(() => {
          setLoginStatuses((prev) => {
            const next = { ...prev };
            delete next[payload.accountId];
            return next;
          });
        }, 8000);

        // Fetch decay once the client has settled
        setTimeout(async () => {
          try {
            if (!api.getDecayInfo) return;
            const decay = await api.getDecayInfo();
            const account = accountsRef.current.find((a) => a.id === payload.accountId);
            if (!account) return;
            await applyDecay(account, decay.soloDecayDays, decay.flexDecayDays, decay.timestamp);
            toast({ title: "Decay updated", description: `${account.summonerName} — ${formatDecayToast(decay.soloDecayDays, decay.flexDecayDays)}` });
          } catch (error) {
            console.error("Failed to fetch decay info:", error);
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
      const account = accountsRef.current.find((a) => matchesConnected(a, payload));
      if (!account) return;
      await applyDecay(account, payload.soloDecayDays, payload.flexDecayDays, payload.timestamp);
      toast({ title: "Decay updated", description: `${account.summonerName} — ${formatDecayToast(payload.soloDecayDays, payload.flexDecayDays)}` });
    });
    return () => {
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, [api, applyDecay, toast]);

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
      try {
        await api.loginAccount({ accountId: account.id, login: account.login, password: account.password, region: account.region });
      } catch (error) {
        const message = error instanceof Error ? error.message : "An unknown error occurred.";
        setLoginStatuses((prev) => ({ ...prev, [account.id]: { accountId: account.id, step: "renderer-error", kind: "error", message } }));
        toast({ title: "Connection failed", description: message, variant: "destructive" });
      }
    },
    [api, toast],
  );

  const refreshConnectedDecay = useCallback(async () => {
    if (!api?.getDecayInfoWithSummoner) {
      toast({ title: "Feature unavailable", description: "Decay lookup needs the desktop app.", variant: "destructive" });
      return;
    }
    setRefreshingDecay(true);
    try {
      const info = await api.getDecayInfoWithSummoner();
      const account = accountsRef.current.find((a) => matchesConnected(a, info));
      if (!account) {
        toast({
          title: "Connected account not in vault",
          description: `${info.gameName || info.summonerName || "The signed-in account"} is not one of your accounts.`,
          variant: "destructive",
        });
        return;
      }
      await applyDecay(account, info.soloDecayDays, info.flexDecayDays, info.timestamp);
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
