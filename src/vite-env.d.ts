/// <reference types="vite/client" />

import type {
  LcuActivity,
  LcuGameEnded,
  LcuLiveGame,
  LcuLobby,
  LcuLookupResult,
  LcuMasteryEntry,
  LcuMatchHistoryResult,
  LcuRankedStatsResult,
  LcuSettings,
  LcuStatus,
} from "@/types/lcu";
import type { CustomGameMode, CustomLobbyCreateRequest, CustomLobbyInvitation, CustomsState } from "@/types/customs";

declare global {
  interface LoginStatusPayload {
    accountId: string;
    step: string;
    kind?: "info" | "success" | "error";
    message?: string;
  }

  interface LoginAccountPayload {
    accountId: string;
    login: string;
    password: string;
    region?: string;
  }

  interface ReadyStatusPayload {
    step: string;
    kind?: "info" | "success" | "error";
    message?: string;
    timestamp?: number;
  }

  interface ChampionSelectStatusPayload {
    step: string;
    kind?: "info" | "success" | "error";
    message?: string;
    timestamp?: number;
  }

  interface DecayUpdatePayload {
    gameName: string;
    tagLine: string;
    summonerName: string;
    puuid: string;
    soloDecayDays: number;
    flexDecayDays: number;
    /** Milliseconds until decay, or -1 when the client does not say. */
    soloDecayInMs?: number;
    flexDecayInMs?: number;
    timestamp: string;
  }

  /** Ordered champion lists per assigned role; DEFAULT covers blind pick, ARAM, customs and roles without a list. */
  type ChampionPickKey = "DEFAULT" | "TOP" | "JUNGLE" | "MIDDLE" | "BOTTOM" | "UTILITY";

  interface ChampionSelectSettings {
    accountId?: string;
    enabled: boolean;
    picks: Record<ChampionPickKey, number[]>;
    bans: number[];
    /** First version's fields: DEFAULT[0] and bans[0], kept for the sidebar's quick pickers */
    pickChampionId?: number | null;
    banChampionId?: number | null;
  }

  type LobbyPosition = "TOP" | "JUNGLE" | "MIDDLE" | "BOTTOM" | "UTILITY" | "FILL" | "UNSELECTED";

  interface AutopilotSettings {
    queueAfterLogin: boolean;
    queueId: number;
    primary: LobbyPosition;
    secondary: LobbyPosition;
    keepPlaying: boolean;
    games: number;
    requeueDelayMs: number;
  }

  type AutopilotStage = "idle" | "lobby" | "queue" | "champ-select" | "in-game" | "post-game" | "requeue" | "done" | "error";

  interface AutopilotStatus {
    active: boolean;
    stage: AutopilotStage;
    gamesPlayed: number;
    gamesTarget: number;
    queueId: number | null;
    message: string;
    /** ms epoch of the next automatic action (play again), null otherwise */
    nextActionAt: number | null;
    updatedAt: number;
  }

  interface AutopilotQueue {
    queueId: number;
    label: string;
    available: boolean;
    needsPositions: boolean;
  }

  interface BackgroundSettings {
    theme: string;
    customColor: string;
  }

  /** Live state of the League client, pushed by the main process. */
  interface ClientStatusPayload {
    clientRunning: boolean;
    loggedIn: boolean;
    gameName?: string;
    tagLine?: string;
    summonerName?: string;
    puuid?: string;
    profileIconId?: number;
    summonerLevel?: number;
    updatedAt?: number;
    /** Region of the signed-in client (from the LCU layer), null when unknown */
    region?: string | null;
    platformId?: string | null;
    state?: string;
    restricted?: boolean;
  }

  /** Accounts cross the IPC bridge as plain objects (credentials encrypted at rest). */
  type StoredAccountRecord = Record<string, unknown>;

  interface LeagueDesktopApi {
    selectLeaguePath: () => Promise<string | null>;
    getLeaguePath: () => Promise<string | null>;
    setLeaguePath: (next: string) => Promise<void>;
    loginAccount: (payload: LoginAccountPayload) => Promise<void>;
    getAutoAcceptEnabled: () => Promise<boolean>;
    setAutoAcceptEnabled: (next: boolean) => Promise<boolean>;
    getRiotApiKey: () => Promise<string | null>;
    setRiotApiKey: (next: string) => Promise<string | null>;
    encryptAccount: (account: StoredAccountRecord) => Promise<StoredAccountRecord>;
    decryptAccount: (encryptedAccount: StoredAccountRecord) => Promise<StoredAccountRecord>;
    quitApp: () => Promise<void>;
    getAppVersion: () => Promise<string>;
    /** "Connect" chosen in the tray menu: the main process only knows the account id */
    onTrayLogin: (callback: (payload: { accountId: string }) => void) => (() => void) | void;
    // Queue autopilot
    getAutopilot: () => Promise<{ settings: AutopilotSettings; status: AutopilotStatus }>;
    setAutopilotSettings: (patch: Partial<AutopilotSettings>) => Promise<AutopilotSettings>;
    startAutopilot: (options?: { games?: number }) => Promise<AutopilotStatus>;
    stopAutopilot: () => Promise<AutopilotStatus>;
    getAutopilotQueues: () => Promise<AutopilotQueue[]>;
    onAutopilotStatus: (callback: (status: AutopilotStatus) => void) => (() => void) | void;
    refreshClient: () => Promise<{ success: boolean; message: string; pid: number }>;
    logoutClient: () => Promise<{ success: boolean }>;
    getClientStatus: () => Promise<ClientStatusPayload>;
    onClientStatus: (callback: (payload: ClientStatusPayload) => void) => (() => void) | void;
    onLoginStatus: (callback: (payload: LoginStatusPayload) => void) => (() => void) | void;
    onReadyStatus: (callback: (payload: ReadyStatusPayload) => void) => (() => void) | void;
    onChampionSelectStatus: (callback: (payload: ChampionSelectStatusPayload) => void) => (() => void) | void;
    setChampionSelectSettings: (settings: ChampionSelectSettings) => Promise<{ success: boolean }>;
    getChampionSelectSettings: () => Promise<ChampionSelectSettings>;
    setAvailability: (status: string) => Promise<{ success: boolean; availability: string }>;
    getRankedStats: () => Promise<Record<string, unknown>>;
    getDecayInfo: () => Promise<{ soloDecayDays: number; flexDecayDays: number; soloDecayInMs?: number; flexDecayInMs?: number; timestamp: string }>;
    getDecayInfoWithSummoner: () => Promise<DecayUpdatePayload>;
    onDecayUpdate: (callback: (payload: DecayUpdatePayload) => void) => (() => void) | void;
    getBackground: () => Promise<BackgroundSettings>;
    setBackground: (settings: Partial<BackgroundSettings>) => Promise<BackgroundSettings>;
    // Accounts file-based storage
    getAccounts: () => Promise<object[]>;
    saveAccounts: (accounts: object[]) => Promise<{ success: boolean }>;
    addAccount: (account: object) => Promise<{ success: boolean }>;
    updateAccount: (account: object) => Promise<{ success: boolean }>;
    deleteAccount: (accountId: string) => Promise<{ success: boolean }>;
    migrateAccountsFromLocalStorage: (accounts: object[]) => Promise<{ migrated: boolean; count: number }>;
    // League client (LCU) integration
    getLcuStatus: () => Promise<LcuStatus>;
    onLcuStatus: (callback: (status: LcuStatus) => void) => (() => void) | void;
    getLcuActivity: () => Promise<LcuActivity>;
    onLcuActivity: (callback: (activity: LcuActivity) => void) => (() => void) | void;
    getLcuLive: () => Promise<LcuLiveGame | null>;
    onLcuLive: (callback: (live: LcuLiveGame | null) => void) => (() => void) | void;
    onLcuGameEnded: (callback: (payload: LcuGameEnded) => void) => (() => void) | void;
    getLcuLastGame: () => Promise<LcuGameEnded | null>;
    getLcuSettings: () => Promise<LcuSettings>;
    setLcuSettings: (patch: Partial<LcuSettings>) => Promise<LcuSettings>;
    lcuLookupSummoner: (payload: { gameName: string; tagLine: string }) => Promise<LcuLookupResult>;
    lcuGetRankedStats: (payload: { puuid?: string }) => Promise<LcuRankedStatsResult>;
    lcuGetMatchHistory: (payload: { puuid?: string; count?: number }) => Promise<LcuMatchHistoryResult>;
    lcuGetMastery: (payload: { puuid?: string; count?: number }) => Promise<LcuMasteryEntry[]>;
    lcuShowClient: () => Promise<{ success: boolean }>;
    lcuRestartClientUx: () => Promise<{ success: boolean }>;
    // Custom game lobby
    lcuGetCustomGameModes: () => Promise<CustomGameMode[]>;
    lcuCreateCustomLobby: (payload: CustomLobbyCreateRequest) => Promise<LcuLobby | null>;
    lcuInviteToLobby: (invitations: CustomLobbyInvitation[]) => Promise<{ invited: number }>;
    lcuAnnounceTeams: (text: string) => Promise<{ posted: boolean }>;
    lcuStartChampSelect: () => Promise<{ started: boolean }>;
    lcuLeaveLobby: () => Promise<{ left: boolean }>;
    // Custom game roster storage
    getCustoms: () => Promise<CustomsState>;
    saveCustoms: (state: CustomsState) => Promise<CustomsState>;
  }

  interface Window {
    api?: LeagueDesktopApi;
  }
}

export {};
