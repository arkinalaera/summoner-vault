import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Region } from "@/types/account";
import type { LcuRanked, LcuSummoner } from "@/types/lcu";
import type { CustomGameMode, CustomPlayer, CustomsLobbySettings, CustomsState } from "@/types/customs";
import {
  ANNOUNCE_WINDOW_MS,
  DEFAULT_RATING,
  announceDecision,
  clampRating,
  formatRiotId,
  importablePlayers,
  parseRiotId,
  ratingFromTier,
  type LobbyImport,
  type PendingAnnouncement,
} from "@/lib/customs";
import { ROSTER_SIZE } from "@/lib/team-balancer";
import { describeRiotError, fetchSummonerData, normalizeDivision, normalizeTier } from "@/lib/riot-api";
import { getProfileIconUrl } from "@/lib/ddragon";
import { useLcu, useLcuActivity } from "@/state/lcu-context";
import { useToast } from "@/hooks/use-toast";

/**
 * The custom game roster: ten players, their ratings and roles, and everything the app
 * needs to look them up and put them in a lobby.
 *
 * The balancing itself lives in `@/lib/team-balancer` and stays out of here — this context
 * only owns state, persistence and the calls that leave the renderer.
 */

export const DEFAULT_QUEUE_ID = 3130;

export const DEFAULT_LOBBY: CustomsLobbySettings = {
  name: "",
  password: "",
  queueId: DEFAULT_QUEUE_ID,
  spectatorPolicy: "AllAllowed",
  announceInChat: true,
};

const EMPTY_STATE: CustomsState = { players: [], lobby: DEFAULT_LOBBY, updatedAt: "" };

function newId(): string {
  return `cp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function blankPlayer(): CustomPlayer {
  return { id: newId(), name: "", rating: DEFAULT_RATING, ratingSource: "manual", roles: [] };
}

export interface CustomsContextValue {
  players: CustomPlayer[];
  lobby: CustomsLobbySettings;
  loaded: boolean;
  /** true when the roster holds exactly ten players. */
  isComplete: boolean;
  /** Player ids currently being looked up. */
  lookingUp: string[];
  gameModes: CustomGameMode[];

  addPlayer: () => void;
  updatePlayer: (id: string, patch: Partial<CustomPlayer>) => void;
  removePlayer: (id: string) => void;
  clearRoster: () => void;
  setLobby: (patch: Partial<CustomsLobbySettings>) => void;

  lookUpPlayer: (id: string) => Promise<void>;
  lookUpEveryone: () => Promise<void>;

  /** What importing the current League lobby would add, recomputed as the lobby changes. */
  lobbyImport: LobbyImport;
  importFromLobby: () => Promise<void>;

  /**
   * The team sheet waiting to be posted, if any. The lobby chat only exists once another
   * player has joined, so the announcement waits for them rather than for a timer.
   */
  pendingAnnouncement: PendingAnnouncement | null;
  armAnnouncement: (text: string) => void;
  /** Keeps the armed sheet in step with the teams on screen. */
  updateAnnouncementText: (text: string) => void;
  cancelAnnouncement: () => void;
}

const CustomsContext = createContext<CustomsContextValue | null>(null);

export function CustomsProvider({ children }: { children: ReactNode }) {
  const { toast } = useToast();
  const lcu = useLcu();
  const { activity } = useLcuActivity();
  const api = typeof window !== "undefined" ? window.api : undefined;

  const [players, setPlayers] = useState<CustomPlayer[]>([]);
  const [lobby, setLobbyState] = useState<CustomsLobbySettings>(DEFAULT_LOBBY);
  const [loaded, setLoaded] = useState(false);
  const [lookingUp, setLookingUp] = useState<string[]>([]);
  const [gameModes, setGameModes] = useState<CustomGameMode[]>([]);
  const [pendingAnnouncement, setPendingAnnouncement] = useState<PendingAnnouncement | null>(null);

  // ---- persistence --------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const state = api?.getCustoms ? await api.getCustoms().catch(() => null) : null;
      if (cancelled) return;
      const next = state ?? EMPTY_STATE;
      setPlayers(Array.isArray(next.players) ? next.players : []);
      setLobbyState({ ...DEFAULT_LOBBY, ...(next.lobby ?? {}) });
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [api]);

  // Persist after the first load only, so an empty initial render never wipes the file.
  const persistedOnce = useRef(false);
  useEffect(() => {
    if (!loaded) return;
    if (!persistedOnce.current) {
      persistedOnce.current = true;
      return;
    }
    if (!api?.saveCustoms) return;
    const timer = setTimeout(() => {
      void api.saveCustoms({ players, lobby, updatedAt: new Date().toISOString() }).catch(() => {});
    }, 300);
    return () => clearTimeout(timer);
  }, [api, loaded, players, lobby]);

  // ---- pick modes offered by the client -----------------------------------
  useEffect(() => {
    if (!api?.lcuGetCustomGameModes || !lcu.isConnected || lcu.isRestricted) return;
    let cancelled = false;
    api
      .lcuGetCustomGameModes()
      .then((modes) => {
        if (!cancelled && Array.isArray(modes)) setGameModes(modes);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [api, lcu.isConnected, lcu.isRestricted]);

  // ---- roster -------------------------------------------------------------
  const addPlayer = useCallback(() => {
    setPlayers((current) => (current.length >= ROSTER_SIZE ? current : [...current, blankPlayer()]));
  }, []);

  const updatePlayer = useCallback((id: string, patch: Partial<CustomPlayer>) => {
    setPlayers((current) => current.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }, []);

  const removePlayer = useCallback((id: string) => {
    setPlayers((current) => current.filter((p) => p.id !== id));
  }, []);

  const clearRoster = useCallback(() => setPlayers([]), []);

  const setLobby = useCallback((patch: Partial<CustomsLobbySettings>) => {
    setLobbyState((current) => ({ ...current, ...patch }));
  }, []);

  // ---- rank lookup --------------------------------------------------------

  /** Shapes what the League client knows about a summoner into roster fields. */
  const fromClient = useCallback(
    (player: CustomPlayer, summoner: LcuSummoner, ranked: LcuRanked | null | undefined, region: Region | null | undefined): Partial<CustomPlayer> => {
      const solo = ranked?.solo ?? null;
      const tier = solo?.tier ? normalizeTier(solo.tier) : "Unranked";
      return {
        name: player.name.trim() || summoner.gameName || summoner.riotId,
        riotId: summoner.riotId || player.riotId,
        region: (region ?? player.region) as Region | undefined,
        lcuPuuid: summoner.puuid,
        summonerId: summoner.summonerId,
        summonerLevel: summoner.summonerLevel,
        iconUrl: getProfileIconUrl(summoner.profileIconId),
        rankTier: tier,
        rankDivision: tier === "Unranked" ? undefined : normalizeDivision(solo?.division),
        leaguePoints: solo?.leaguePoints ?? 0,
        wins: solo?.wins ?? 0,
        losses: solo?.losses ?? 0,
        lookedUpAt: new Date().toISOString(),
        lookupError: undefined,
      };
    },
    [],
  );

  /**
   * Resolves who a player is and what they are ranked.
   *
   * The client's own id comes first: a player imported from a lobby has one but no name,
   * because `/lol-lobby/v2/lobby` reports no identity at all. Failing that, the Riot ID is
   * looked up through the client (free, its own region), then through the Riot API.
   */
  const lookUpOne = useCallback(
    async (player: CustomPlayer): Promise<Partial<CustomPlayer>> => {
      const clientReady = !!api?.lcuGetRankedStats && lcu.isConnected && !lcu.isRestricted;

      if (clientReady && player.lcuPuuid) {
        const stats = await api!.lcuGetRankedStats({ puuid: player.lcuPuuid }).catch(() => null);
        if (stats?.summoner) return fromClient(player, stats.summoner, stats.ranked, stats.region);
      }

      const parts = parseRiotId(player.riotId);
      if (!parts) throw new Error("Enter a Riot ID (Name#TAG) first.");

      if (clientReady && api?.lcuLookupSummoner) {
        const found = await api.lcuLookupSummoner(parts).catch(() => null);
        if (found?.summoner) {
          const stats = await api.lcuGetRankedStats({ puuid: found.summoner.puuid }).catch(() => null);
          return fromClient(player, found.summoner, stats?.ranked, found.region);
        }
      }

      const region = player.region ?? lcu.status.region ?? "EUW";
      const data = await fetchSummonerData(formatRiotId(parts), region);
      const tier = normalizeTier(data.soloRankTier);
      return {
        name: player.name.trim() || data.summonerName || parts.gameName,
        riotId: data.summonerName || formatRiotId(parts),
        region,
        puuid: data.puuid,
        summonerLevel: data.summonerLevel,
        iconUrl: data.iconUrl,
        rankTier: tier,
        rankDivision: tier === "Unranked" ? undefined : normalizeDivision(data.soloRankDivision),
        leaguePoints: data.soloLeaguePoints,
        wins: data.soloWins,
        losses: data.soloLosses,
        lookedUpAt: new Date().toISOString(),
        lookupError: undefined,
      };
    },
    [api, fromClient, lcu.isConnected, lcu.isRestricted, lcu.status.region],
  );

  /** A rank only suggests a rating; a rating the user typed is never overwritten. */
  const applyLookup = useCallback((player: CustomPlayer, found: Partial<CustomPlayer>): Partial<CustomPlayer> => {
    if (player.ratingSource === "manual") return found;
    const suggested = ratingFromTier(found.rankTier);
    return suggested === null ? found : { ...found, rating: clampRating(suggested) };
  }, []);

  /**
   * Looks a player up from the player object rather than from the roster, so a player
   * built a moment ago can be resolved without waiting for the state to settle.
   */
  const runLookup = useCallback(
    async (player: CustomPlayer) => {
      setLookingUp((current) => (current.includes(player.id) ? current : [...current, player.id]));
      try {
        const found = await lookUpOne(player);
        updatePlayer(player.id, applyLookup(player, found));
      } catch (error) {
        const described = error instanceof Error && error.name === "RiotApiError" ? describeRiotError(error).description : error instanceof Error ? error.message : "Lookup failed.";
        updatePlayer(player.id, { lookupError: described });
      } finally {
        setLookingUp((current) => current.filter((x) => x !== player.id));
      }
    },
    [applyLookup, lookUpOne, updatePlayer],
  );

  const lookUpPlayer = useCallback(
    async (id: string) => {
      const player = players.find((p) => p.id === id);
      if (player) await runLookup(player);
    },
    [players, runLookup],
  );

  /** One failure never cancels the others: each player reports its own outcome. */
  const lookUpEveryone = useCallback(async () => {
    const targets = players.filter((p) => parseRiotId(p.riotId));
    if (targets.length === 0) {
      toast({ title: "Nothing to look up", description: "Add a Riot ID (Name#TAG) to at least one player." });
      return;
    }
    for (const player of targets) {
      // Sequential on purpose: the Riot API fallback shares a rate-limit budget.
      await lookUpPlayer(player.id);
    }
  }, [lookUpPlayer, players, toast]);

  // ---- import from the League lobby ---------------------------------------
  const lobbyImport = useMemo(() => importablePlayers(activity.lobby, players), [activity.lobby, players]);

  /**
   * Adds everyone standing in the lobby who is not already in the roster, then resolves
   * their ranks. Nobody is ever removed: ratings tuned on earlier evenings stay put.
   */
  const importFromLobby = useCallback(async () => {
    const { toAdd, alreadyPresent, noRoom } = importablePlayers(activity.lobby, players);
    if (toAdd.length === 0) {
      toast({
        title: "Nothing to import",
        description: alreadyPresent > 0 ? "Everyone in the lobby is already in the roster." : "No one to import from the lobby.",
      });
      return;
    }

    setPlayers((current) => [...current, ...toAdd]);
    const parts = [`${toAdd.length} player${toAdd.length === 1 ? "" : "s"} imported`];
    if (alreadyPresent) parts.push(`${alreadyPresent} already in the roster`);
    if (noRoom) parts.push(`${noRoom} left out, roster full`);
    toast({ title: "Lobby imported", description: parts.join(" · ") });

    // Ranks come from a second call, and they are what turns the default rating into a real one.
    for (const player of toAdd) {
      if (player.lcuPuuid || parseRiotId(player.riotId)) await runLookup(player);
    }
  }, [activity.lobby, players, runLookup, toast]);

  // ---- announcement waiting for the lobby to fill ------------------------
  const armAnnouncement = useCallback((text: string) => {
    setPendingAnnouncement({ text, armedAt: Date.now() });
  }, []);

  const updateAnnouncementText = useCallback((text: string) => {
    setPendingAnnouncement((current) => (current ? { ...current, text } : current));
  }, []);

  const cancelAnnouncement = useCallback(() => setPendingAnnouncement(null), []);

  /** Set once the armed announcement has actually seen its lobby, so a later gap means "closed". */
  const lobbyWasSeen = useRef(false);
  const posting = useRef(false);

  useEffect(() => {
    if (!pendingAnnouncement) {
      lobbyWasSeen.current = false;
      return;
    }
    const openLobby = activity.lobby;
    if (openLobby) lobbyWasSeen.current = true;

    const decision = announceDecision(pendingAnnouncement, openLobby, { lobbyWasSeen: lobbyWasSeen.current });
    if (decision === "idle" || decision === "wait") return;
    if (decision === "cancelled" || decision === "expired") {
      setPendingAnnouncement(null);
      return;
    }

    if (posting.current || !api?.lcuAnnounceTeams) return;
    posting.current = true;
    const text = pendingAnnouncement.text;
    setPendingAnnouncement(null);
    api
      .lcuAnnounceTeams(text)
      .then(() => toast({ title: "Teams posted in the lobby chat" }))
      .catch((error: unknown) =>
        toast({
          title: "Teams not posted",
          description: error instanceof Error ? error.message : "Use Copy and paste them in the lobby.",
          variant: "destructive",
        }),
      )
      .finally(() => {
        posting.current = false;
      });
  }, [api, activity.lobby, pendingAnnouncement, toast]);

  // Nothing should fire an hour later: the wait gives up on its own.
  useEffect(() => {
    if (!pendingAnnouncement) return;
    const remaining = pendingAnnouncement.armedAt + ANNOUNCE_WINDOW_MS - Date.now();
    const timer = setTimeout(() => setPendingAnnouncement(null), Math.max(0, remaining));
    return () => clearTimeout(timer);
  }, [pendingAnnouncement]);

  const value = useMemo<CustomsContextValue>(
    () => ({
      players,
      lobby,
      loaded,
      isComplete: players.length === ROSTER_SIZE,
      lookingUp,
      gameModes,
      addPlayer,
      updatePlayer,
      removePlayer,
      clearRoster,
      setLobby,
      lookUpPlayer,
      lookUpEveryone,
      lobbyImport,
      importFromLobby,
      pendingAnnouncement,
      armAnnouncement,
      updateAnnouncementText,
      cancelAnnouncement,
    }),
    [
      addPlayer,
      armAnnouncement,
      cancelAnnouncement,
      clearRoster,
      gameModes,
      importFromLobby,
      lobby,
      lobbyImport,
      loaded,
      lookUpEveryone,
      lookUpPlayer,
      lookingUp,
      pendingAnnouncement,
      players,
      removePlayer,
      setLobby,
      updateAnnouncementText,
      updatePlayer,
    ],
  );

  return <CustomsContext.Provider value={value}>{children}</CustomsContext.Provider>;
}

export function useCustoms(): CustomsContextValue {
  const context = useContext(CustomsContext);
  if (!context) throw new Error("useCustoms must be used inside a CustomsProvider");
  return context;
}
