import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useToast } from "@/hooks/use-toast";

export type Availability = "chat" | "away" | "offline" | "mobile";

export const AVAILABILITY_LABEL: Record<Availability, string> = {
  chat: "Online",
  away: "Away",
  offline: "Appear offline",
  mobile: "Mobile",
};

export interface AutoPickBanSettings {
  enabled: boolean;
  pickChampionId: number | null;
  banChampionId: number | null;
}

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
  setAutoPickBan: (patch: Partial<AutoPickBanSettings>) => Promise<void>;

  refreshClient: () => Promise<void>;
  refreshingClient: boolean;
  logoutClient: () => Promise<void>;
  loggingOut: boolean;
  quitApp: () => Promise<void>;

  appVersion: string;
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
  const [autoPickBan, setAutoPickBanState] = useState<AutoPickBanSettings>({ enabled: false, pickChampionId: null, banChampionId: null });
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
        if (pickBan) {
          setAutoPickBanState({
            enabled: !!pickBan.enabled,
            pickChampionId: pickBan.pickChampionId ?? null,
            banChampionId: pickBan.banChampionId ?? null,
          });
        }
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
    async (patch: Partial<AutoPickBanSettings>) => {
      const next = { ...autoPickBan, ...patch };
      if (!api?.setChampionSelectSettings) {
        toast({ title: "Feature unavailable", description: "Auto pick/ban needs the desktop app.", variant: "destructive" });
        return;
      }
      try {
        await api.setChampionSelectSettings(next);
        setAutoPickBanState(next);
      } catch (error) {
        toast({ title: "Auto pick/ban not saved", description: error instanceof Error ? error.message : "Unknown error.", variant: "destructive" });
      }
    },
    [api, autoPickBan, toast],
  );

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
      refreshClient,
      refreshingClient,
      logoutClient,
      loggingOut,
      quitApp,
      appVersion,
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
      refreshClient,
      refreshingClient,
      logoutClient,
      loggingOut,
      quitApp,
      appVersion,
    ],
  );

  return <ClientContext.Provider value={value}>{children}</ClientContext.Provider>;
}

export function useClient(): ClientContextValue {
  const ctx = useContext(ClientContext);
  if (!ctx) throw new Error("useClient must be used inside <ClientProvider>");
  return ctx;
}
