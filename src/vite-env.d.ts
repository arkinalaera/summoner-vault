/// <reference types="vite/client" />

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
    timestamp: string;
  }

  interface ChampionSelectSettings {
    accountId?: string;
    enabled: boolean;
    pickChampionId: number | null;
    banChampionId: number | null;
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
    getDecayInfo: () => Promise<{ soloDecayDays: number; flexDecayDays: number; timestamp: string }>;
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
  }

  interface Window {
    api?: LeagueDesktopApi;
  }
}

export {};
