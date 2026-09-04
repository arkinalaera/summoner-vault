import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useToast } from "@/hooks/use-toast";
import { checkForUpdate, type ReleaseInfo } from "@/lib/updates";
import { DEFAULT_AUTOPILOT, FALLBACK_QUEUES, IDLE_AUTOPILOT, applyPickBanPatch, normalizePickBan, type AutoPickBanPatch, type AutoPickBanSettings } from "@/lib/automation";

export type Availability = "chat" | "away" | "offline" | "mobile";

export const AVAILABILITY_LABEL: Record<Availability, string> = {
  chat: "Online",
  away: "Away",
  offline: "Appear offline",
  mobile: "Mobile",
};

export type { AutoPickBanPatch, AutoPickBanSettings } from "@/lib/automation";

export interface AutopilotState {
  settings: AutopilotSettings;
  status: AutopilotStatus;
  queues: AutopilotQueue[];
  loaded: boolean;
}

export interface UpdateState {
  checking: boolean;
  /** ms epoch of the last answer (cached or fresh), null before the first one */
  checkedAt: number | null;
  latest: ReleaseInfo | null;
  updateAvailable: boolean;
  /** why the last check failed, null otherwise */
  error: string | null;
}

const NO_UPDATE: UpdateState = { checking: false, checkedAt: null, latest: null, updateAvailable: false, error: null };

export interface ClientContextValue {
  /** true when running inside Electron with the preload bridge */
  isDesktop: boolean;
  status: ClientStatusPayload;

  leaguePath: string;
  leaguePathLoaded: boolean;
  setLeaguePath: (path: string) => Promise<void>;
  selectLeaguePath: () => Promise<string | null>;

  /** null while unknown */
  hasApiKey: boolean | null;
  refreshApiKeyPresence: () => Promise<void>;

  availability: Availability;
  setAvailability: (next: Availability) => Promise<void>;

  autoAccept: boolean;
  autoAcceptBusy: boolean;
  setAutoAccept: (enabled: boolean) => Promise<void>;

  autoPickBan: AutoPickBanSettings;
  setAutoPickBan: (patch: AutoPickBanPatch) => Promise<void>;

  /** Queue autopilot: queue after login, keep playing N games */
  autopilot: AutopilotState;
  setAutopilotSettings: (patch: Partial<AutopilotSettings>) => Promise<void>;
  startAutopilot: (options?: { games?: number }) => Promise<boolean>;
  stopAutopilot: () => Promise<void>;
  refreshAutopilotQueues: () => Promise<void>;

  refreshClient: () => Promise<void>;
  refreshingClient: boolean;
  logoutClient: () => Promise<void>;
  loggingOut: boolean;
  quitApp: () => Promise<void>;

  appVersion: string;

  /** Latest GitHub release compared with the running version */
  update: UpdateState;
  checkForUpdates: (force?: boolean) => Promise<void>;
  /** Opens a link in the system browser (the desktop app routes window.open there) */
  openExternal: (url: string) => void;
}

const ClientContext = createContext<ClientContextValue | null>(null);

const DISCONNECTED: ClientStatusPayload = { clientRunning: false, loggedIn: false };

export function ClientProvider({ children }: { children: ReactNode }) {
  const { toast } = useToast();
  const api = typeof window !== "undefined" ? window.api : undefined;
  const isDesktop = !!api?.getAccounts;

  const [status, setStatus] = useState<ClientStatusPayload>(DISCONNECTED);
  const [leaguePath, setLeaguePathState] = useState("");
  const [leaguePathLoaded, setLeaguePathLoaded] = useState(false);
  const [hasApiKey, setHasApiKey] = useState<boolean | null>(null);
  const [availability, setAvailabilityState] = useState<Availability>("chat");
  const [autoAccept, setAutoAcceptState] = useState(false);
  const [autoAcceptBusy, setAutoAcceptBusy] = useState(false);
  const [autoPickBan, setAutoPickBanState] = useState<AutoPickBanSettings>(() => normalizePickBan(null));
  const [autopilot, setAutopilot] = useState<AutopilotState>({ settings: DEFAULT_AUTOPILOT, status: IDLE_AUTOPILOT, queues: FALLBACK_QUEUES, loaded: false });
  const [refreshingClient, setRefreshingClient] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [appVersion, setAppVersion] = useState("");

  // ---- initial loads --------------------------------------------------
  useEffect(() => {
    if (!api) {
      setLeaguePathLoaded(true);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const [path, autoAcceptEnabled, pickBan, clientStatus, version] = await Promise.all([
          api.getLeaguePath?.().catch(() => null),
          api.getAutoAcceptEnabled?.().catch(() => false),
          api.getChampionSelectSettings?.().catch(() => null),
          api.getClientStatus?.().catch(() => DISCONNECTED),
          api.getAppVersion?.().catch(() => ""),
        ]);
        if (cancelled) return;
        setLeaguePathState(path ?? "");
        setAutoAcceptState(!!autoAcceptEnabled);
        if (pickBan) setAutoPickBanState(normalizePickBan(pickBan));
        if (clientStatus) setStatus(clientStatus);
        if (version) setAppVersion(version);
      } finally {
        if (!cancelled) setLeaguePathLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api]);

  const refreshApiKeyPresence = useCallback(async () => {
    if (!api?.getRiotApiKey) {
      setHasApiKey(false);
      return;
    }
    try {
      const key = await api.getRiotApiKey();
      setHasApiKey(!!key && key.trim().length > 0);
    } catch {
      setHasApiKey(false);
    }
  }, [api]);

  useEffect(() => {
    refreshApiKeyPresence();
  }, [refreshApiKeyPresence]);

  // ---- push events ----------------------------------------------------
  useEffect(() => {
    if (!api?.onClientStatus) return;
    const unsubscribe = api.onClientStatus((payload) => {
      if (payload) setStatus(payload);
    });
    return () => {
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, [api]);

  useEffect(() => {
    if (!api?.onReadyStatus) return;
    const unsubscribe = api.onReadyStatus((payload) => {
      if (!payload) return;
      toast({
        title: "Auto accept",
        description: payload.message ?? "A ready check has been accepted.",
        variant: payload.kind === "error" ? "destructive" : "default",
      });
    });
    return () => {
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, [api, toast]);

  useEffect(() => {
    if (!api?.onChampionSelectStatus) return;
    const unsubscribe = api.onChampionSelectStatus((payload) => {
      if (!payload) return;
      toast({
        title: "Champion select",
        description: payload.message ?? "Champion select automation ran.",
        variant: payload.kind === "error" ? "destructive" : "default",
      });
    });
    return () => {
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, [api, toast]);

  // ---- actions --------------------------------------------------------
  const setLeaguePath = useCallback(
    async (path: string) => {
      setLeaguePathState(path);
      if (!api?.setLeaguePath) return;
      await api.setLeaguePath(path);
    },
    [api],
  );

  const selectLeaguePath = useCallback(async () => {
    if (!api?.selectLeaguePath) {
      toast({ title: "Action unavailable", description: "The native file dialog needs the desktop app.", variant: "destructive" });
      return null;
    }
    const selected = await api.selectLeaguePath();
    if (selected) setLeaguePathState(selected);
    return selected;
  }, [api, toast]);

  const setAvailability = useCallback(
    async (next: Availability) => {
      if (!api?.setAvailability) {
        toast({ title: "Feature unavailable", description: "Changing your status needs the desktop app.", variant: "destructive" });
        return;
      }
      try {
        await api.setAvailability(next);
        setAvailabilityState(next);
        toast({ title: "Status changed", description: `You now appear as ${AVAILABILITY_LABEL[next].toLowerCase()}.` });
      } catch (error) {
        toast({
          title: "Status not changed",
          description: error instanceof Error ? error.message : "Is the League client open and signed in?",
          variant: "destructive",
        });
      }
    },
    [api, toast],
  );

  const setAutoAccept = useCallback(
    async (enabled: boolean) => {
      if (!api?.setAutoAcceptEnabled) {
        toast({ title: "Feature unavailable", description: "Auto accept needs the desktop app.", variant: "destructive" });
        return;
      }
      setAutoAcceptBusy(true);
      try {
        const result = await api.setAutoAcceptEnabled(enabled);
        setAutoAcceptState(!!result);
        toast({ title: result ? "Auto accept on" : "Auto accept off", description: result ? "Ready checks will be accepted for you." : "You will accept ready checks yourself." });
      } catch (error) {
        toast({ title: "Auto accept not changed", description: error instanceof Error ? error.message : "Unknown error.", variant: "destructive" });
      } finally {
        setAutoAcceptBusy(false);
      }
    },
    [api, toast],
  );

  const setAutoPickBan = useCallback(
    async (patch: AutoPickBanPatch) => {
      const next = applyPickBanPatch(autoPickBan, patch);
      if (!api?.setChampionSelectSettings) {
        toast({ title: "Feature unavailable", description: "Auto pick/ban needs the desktop app.", variant: "destructive" });
        return;
      }
      try {
        const result = await api.setChampionSelectSettings({ enabled: next.enabled, picks: next.picks, bans: next.bans });
        setAutoPickBanState(result && typeof result === "object" && "settings" in result && result.settings ? normalizePickBan(result.settings as ChampionSelectSettings) : next);
      } catch (error) {
        toast({ title: "Auto pick/ban not saved", description: error instanceof Error ? error.message : "Unknown error.", variant: "destructive" });
      }
    },
    [api, autoPickBan, toast],
  );

  // ---- queue autopilot ----------------------------------------------------
  useEffect(() => {
    if (!api?.getAutopilot) return;
    let cancelled = false;
    (async () => {
      try {
        const [initial, queues] = await Promise.all([api.getAutopilot(), api.getAutopilotQueues?.().catch(() => null)]);
        if (cancelled) return;
        setAutopilot({ settings: { ...DEFAULT_AUTOPILOT, ...initial.settings }, status: initial.status ?? IDLE_AUTOPILOT, queues: queues && queues.length > 0 ? queues : FALLBACK_QUEUES, loaded: true });
      } catch {
        if (!cancelled) setAutopilot((prev) => ({ ...prev, loaded: true }));
      }
    })();
    const unsubscribe = api.onAutopilotStatus?.((status) => {
      if (status) setAutopilot((prev) => ({ ...prev, status }));
    });
    return () => {
      cancelled = true;
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, [api]);

  // The end of a session is worth a toast: the sidebar line disappears with it
  const lastStageRef = useRef<AutopilotStage>("idle");
  useEffect(() => {
    const { stage, message, gamesPlayed } = autopilot.status;
    const previous = lastStageRef.current;
    lastStageRef.current = stage;
    if (stage === previous) return;
    if (stage === "done") toast({ title: "Autopilot finished", description: message || `${gamesPlayed} game${gamesPlayed === 1 ? "" : "s"} played.` });
    else if (stage === "error" && previous !== "idle") toast({ title: "Autopilot stopped", description: message || "The session ended with an error.", variant: "destructive" });
  }, [autopilot.status, toast]);

  const setAutopilotSettings = useCallback(
    async (patch: Partial<AutopilotSettings>) => {
      const next = { ...autopilot.settings, ...patch };
      setAutopilot((prev) => ({ ...prev, settings: next }));
      if (!api?.setAutopilotSettings) return;
      try {
        const saved = await api.setAutopilotSettings(patch);
        setAutopilot((prev) => ({ ...prev, settings: { ...DEFAULT_AUTOPILOT, ...saved } }));
      } catch (error) {
        toast({ title: "Autopilot not saved", description: error instanceof Error ? error.message : "Unknown error.", variant: "destructive" });
      }
    },
    [api, autopilot.settings, toast],
  );

  const startAutopilot = useCallback(
    async (options: { games?: number } = {}) => {
      if (!api?.startAutopilot) {
        toast({ title: "Feature unavailable", description: "The queue autopilot needs the desktop app.", variant: "destructive" });
        return false;
      }
      try {
        const status = await api.startAutopilot(options);
        setAutopilot((prev) => ({ ...prev, status }));
        const label = autopilot.queues.find((q) => q.queueId === status.queueId)?.label ?? "the queue";
        toast({ title: "Autopilot started", description: `Queueing for ${label}${status.gamesTarget > 1 ? ` · ${status.gamesTarget} games` : ""}.` });
        return true;
      } catch (error) {
        toast({ title: "Autopilot could not start", description: error instanceof Error ? error.message : "Is the League client signed in?", variant: "destructive" });
        return false;
      }
    },
    [api, autopilot.queues, toast],
  );

  const stopAutopilot = useCallback(async () => {
    if (!api?.stopAutopilot) return;
    try {
      const status = await api.stopAutopilot();
      setAutopilot((prev) => ({ ...prev, status }));
      toast({ title: "Autopilot stopped", description: "No more automatic queueing until you start it again." });
    } catch (error) {
      toast({ title: "Autopilot not stopped", description: error instanceof Error ? error.message : "Unknown error.", variant: "destructive" });
    }
  }, [api, toast]);

  const refreshAutopilotQueues = useCallback(async () => {
    if (!api?.getAutopilotQueues) return;
    try {
      const queues = await api.getAutopilotQueues();
      if (queues && queues.length > 0) setAutopilot((prev) => ({ ...prev, queues }));
    } catch {
      /* keep the previous list */
    }
  }, [api]);

  const refreshClient = useCallback(async () => {
    if (!api?.refreshClient) {
      toast({ title: "Feature unavailable", description: "Reloading the client needs the desktop app.", variant: "destructive" });
      return;
    }
    setRefreshingClient(true);
    try {
      await api.refreshClient();
      toast({ title: "Client reloaded", description: "The League client interface was restarted." });
    } catch (error) {
      toast({ title: "Client not reloaded", description: error instanceof Error ? error.message : "Is the League client running?", variant: "destructive" });
    } finally {
      setRefreshingClient(false);
    }
  }, [api, toast]);

  const logoutClient = useCallback(async () => {
    if (!api?.logoutClient) {
      toast({ title: "Feature unavailable", description: "Signing out needs the desktop app.", variant: "destructive" });
      return;
    }
    setLoggingOut(true);
    try {
      await api.logoutClient();
      toast({ title: "Signed out", description: "The League client is back on its login screen." });
    } catch (error) {
      toast({ title: "Sign out failed", description: error instanceof Error ? error.message : "Is the League client running?", variant: "destructive" });
    } finally {
      setLoggingOut(false);
    }
  }, [api, toast]);

  const quitApp = useCallback(async () => {
    await api?.quitApp?.();
  }, [api]);

  // ---- updates ----------------------------------------------------------
  const [update, setUpdate] = useState<UpdateState>(NO_UPDATE);

  const checkForUpdates = useCallback(
    async (force = false) => {
      if (!appVersion) return;
      setUpdate((prev) => ({ ...prev, checking: true, error: null }));
      try {
        const result = await checkForUpdate({ currentVersion: appVersion, force });
        setUpdate({ checking: false, checkedAt: result.checkedAt, latest: result.latest, updateAvailable: result.updateAvailable, error: null });
      } catch (error) {
        setUpdate((prev) => ({ ...prev, checking: false, error: error instanceof Error ? error.message : "Unknown error" }));
      }
    },
    [appVersion],
  );

  // One quiet check per launch (answered from the cache inside the interval)
  useEffect(() => {
    if (isDesktop && appVersion) void checkForUpdates();
  }, [isDesktop, appVersion, checkForUpdates]);

  const openExternal = useCallback((url: string) => {
    window.open(url, "_blank", "noopener,noreferrer");
  }, []);

  const value = useMemo<ClientContextValue>(
    () => ({
      isDesktop,
      status,
      leaguePath,
      leaguePathLoaded,
      setLeaguePath,
      selectLeaguePath,
      hasApiKey,
      refreshApiKeyPresence,
      availability,
      setAvailability,
      autoAccept,
      autoAcceptBusy,
      setAutoAccept,
      autoPickBan,
      setAutoPickBan,
      autopilot,
      setAutopilotSettings,
      startAutopilot,
      stopAutopilot,
      refreshAutopilotQueues,
      refreshClient,
      refreshingClient,
      logoutClient,
      loggingOut,
      quitApp,
      appVersion,
      update,
      checkForUpdates,
      openExternal,
    }),
    [
      isDesktop,
      status,
      leaguePath,
      leaguePathLoaded,
      setLeaguePath,
      selectLeaguePath,
      hasApiKey,
      refreshApiKeyPresence,
      availability,
      setAvailability,
      autoAccept,
      autoAcceptBusy,
      setAutoAccept,
      autoPickBan,
      setAutoPickBan,
      autopilot,
      setAutopilotSettings,
      startAutopilot,
      stopAutopilot,
      refreshAutopilotQueues,
      refreshClient,
      refreshingClient,
      logoutClient,
      loggingOut,
      quitApp,
      appVersion,
      update,
      checkForUpdates,
      openExternal,
    ],
  );

  return <ClientContext.Provider value={value}>{children}</ClientContext.Provider>;
}

export function useClient(): ClientContextValue {
  const ctx = useContext(ClientContext);
  if (!ctx) throw new Error("useClient must be used inside <ClientProvider>");
  return ctx;
}
