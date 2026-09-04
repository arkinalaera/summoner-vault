import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { LcuActivity, LcuGameEnded, LcuLiveGame, LcuSettings, LcuStatus } from "@/types/lcu";
import { useToast } from "@/hooks/use-toast";

/**
 * Live state of the League client as pushed by the main process (electron/lcu):
 * connection status and signed-in summoner, what the player is doing (lobby, queue,
 * champion select, game), the in-game scoreboard and the last captured game.
 * Everything degrades to "disconnected" when the app runs without League or outside Electron.
 */

export const DEFAULT_LCU_STATUS: LcuStatus = {
  state: "disconnected",
  restricted: false,
  clientRunning: false,
  loggedIn: false,
  summoner: null,
  region: null,
  rawRegion: "",
  platformId: null,
  locale: "",
  loginState: "",
  patch: null,
  source: null,
  port: null,
  wsConnected: false,
  tlsMode: "verified",
  lastError: null,
  updatedAt: 0,
};

export const DEFAULT_LCU_ACTIVITY: LcuActivity = {
  phase: "None",
  gameflow: null,
  lobby: null,
  champSelect: null,
  matchmaking: null,
  readyCheck: null,
  updatedAt: 0,
};

export const DEFAULT_LCU_SETTINGS: LcuSettings = { captureGames: true, liveGame: true, notifyGameEnd: true };

export interface LcuContextValue {
  /** true when the desktop bridge exposes the LCU layer */
  available: boolean;
  status: LcuStatus;
  settings: LcuSettings;
  settingsLoaded: boolean;
  isConnected: boolean;
  isRestricted: boolean;
  updateSettings: (patch: Partial<LcuSettings>) => Promise<void>;
  showClient: () => Promise<void>;
  restartClientUx: () => Promise<void>;
}

/**
 * What the player is doing right now, kept in its own context.
 *
 * The client pushes an activity snapshot several times a second while a queue or a champion
 * select is running (the countdowns are part of the payload). Sharing one context with the
 * connection status would re-render every consumer of `useLcu` — the whole account list
 * included — at that rate, so the two are separated and only the cards that show the
 * activity subscribe to it.
 */
export interface LcuActivityValue {
  activity: LcuActivity;
  live: LcuLiveGame | null;
  lastGame: LcuGameEnded | null;
}

const LcuContext = createContext<LcuContextValue | null>(null);
const LcuActivityContext = createContext<LcuActivityValue | null>(null);

export function LcuProvider({ children }: { children: ReactNode }) {
  const { toast } = useToast();
  const api = typeof window !== "undefined" ? window.api : undefined;
  const available = !!api?.getLcuStatus;

  const [status, setStatus] = useState<LcuStatus>(DEFAULT_LCU_STATUS);
  const [activity, setActivity] = useState<LcuActivity>(DEFAULT_LCU_ACTIVITY);
  const [live, setLive] = useState<LcuLiveGame | null>(null);
  const [lastGame, setLastGame] = useState<LcuGameEnded | null>(null);
  const [settings, setSettings] = useState<LcuSettings>(DEFAULT_LCU_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  // ---- initial state + push events ---------------------------------------
  useEffect(() => {
    if (!api?.getLcuStatus) {
      setSettingsLoaded(true);
      return;
    }
    let cancelled = false;
    (async () => {
      const [s, a, l, g, cfg] = await Promise.all([
        api.getLcuStatus().catch(() => null),
        api.getLcuActivity?.().catch(() => null),
        api.getLcuLive?.().catch(() => null),
        api.getLcuLastGame?.().catch(() => null),
        api.getLcuSettings?.().catch(() => null),
      ]);
      if (cancelled) return;
      if (s) setStatus(s);
      if (a) setActivity(a);
      setLive(l ?? null);
      setLastGame(g ?? null);
      if (cfg) setSettings({ ...DEFAULT_LCU_SETTINGS, ...cfg });
      setSettingsLoaded(true);
    })();

    const offs = [
      api.onLcuStatus?.((s) => s && setStatus(s)),
      api.onLcuActivity?.((a) => a && setActivity(a)),
      api.onLcuLive?.((l) => setLive(l ?? null)),
      api.onLcuGameEnded?.((g) => g && setLastGame(g)),
    ];
    return () => {
      cancelled = true;
      for (const off of offs) if (typeof off === "function") off();
    };
  }, [api]);

  // ---- actions ------------------------------------------------------------
  const updateSettings = useCallback(
    async (patch: Partial<LcuSettings>) => {
      const next = { ...settings, ...patch };
      setSettings(next);
      if (!api?.setLcuSettings) return;
      try {
        const saved = await api.setLcuSettings(patch);
        if (saved) setSettings({ ...DEFAULT_LCU_SETTINGS, ...saved });
      } catch (error) {
        toast({ title: "Setting not saved", description: error instanceof Error ? error.message : "Unknown error.", variant: "destructive" });
      }
    },
    [api, settings, toast],
  );

  const showClient = useCallback(async () => {
    if (!api?.lcuShowClient) return;
    try {
      await api.lcuShowClient();
    } catch (error) {
      toast({ title: "Client not shown", description: error instanceof Error ? error.message : "Is the League client running?", variant: "destructive" });
    }
  }, [api, toast]);

  const restartClientUx = useCallback(async () => {
    if (!api?.lcuRestartClientUx) return;
    try {
      await api.lcuRestartClientUx();
      toast({ title: "Client interface restarting", description: "The League client window will reopen in a few seconds." });
    } catch (error) {
      toast({ title: "Client not restarted", description: error instanceof Error ? error.message : "Is the League client running?", variant: "destructive" });
    }
  }, [api, toast]);

  const value = useMemo<LcuContextValue>(
    () => ({
      available,
      status,
      settings,
      settingsLoaded,
      isConnected: status.state === "connected" && !status.restricted,
      isRestricted: status.restricted,
      updateSettings,
      showClient,
      restartClientUx,
    }),
    [available, status, settings, settingsLoaded, updateSettings, showClient, restartClientUx],
  );

  const activityValue = useMemo<LcuActivityValue>(() => ({ activity, live, lastGame }), [activity, live, lastGame]);

  return (
    <LcuContext.Provider value={value}>
      <LcuActivityContext.Provider value={activityValue}>{children}</LcuActivityContext.Provider>
    </LcuContext.Provider>
  );
}

export function useLcu(): LcuContextValue {
  const ctx = useContext(LcuContext);
  if (!ctx) throw new Error("useLcu must be used inside <LcuProvider>");
  return ctx;
}

/** Subscribes to the live activity only — see the note on {@link LcuActivityValue}. */
export function useLcuActivity(): LcuActivityValue {
  const ctx = useContext(LcuActivityContext);
  if (!ctx) throw new Error("useLcuActivity must be used inside <LcuProvider>");
  return ctx;
}
