export type RankTier =
  | "Iron"
  | "Bronze"
  | "Silver"
  | "Gold"
  | "Platinum"
  | "Emerald"
  | "Diamond"
  | "Master"
  | "Grandmaster"
  | "Challenger"
  | "Unranked";

export type RankDivision = "I" | "II" | "III" | "IV";

export type Region = "EUW" | "EUNE" | "NA" | "KR" | "BR" | "LAN" | "LAS" | "OCE" | "RU" | "TR" | "JP";

/** A point of rank history, recorded whenever a sync observes a change. */
export interface RankSnapshot {
  /** ISO timestamp of the observation */
  t: string;
  tier: RankTier;
  division?: RankDivision;
  lp: number;
  wins: number;
  losses: number;
}

export interface Account {
  id: string;
  accountName: string;
  summonerName: string;
  region: Region;

  /** Riot PUUID — lets syncs survive renames and skip the account lookup call. */
  puuid?: string;
  /**
   * The League client's own id for this account. The client and the Riot API use different
   * PUUID spaces (36-char UUID vs 78-char id), so the two are never interchangeable.
   */
  lcuPuuid?: string;
  summonerLevel?: number;

  // SOLOQ
  rankTier: RankTier;
  rankDivision?: RankDivision;
  gamesCount: number;
  leaguePoints?: number;
  wins?: number;
  losses?: number;
  hotStreak?: boolean;
  veteran?: boolean;
  freshBlood?: boolean;
  /** Riot's own inactivity flag (decay warning) */
  inactive?: boolean;

  // FLEX
  flexRankTier?: RankTier;
  flexRankDivision?: RankDivision;
  flexGamesCount?: number;
  flexLeaguePoints?: number;
  flexWins?: number;
  flexLosses?: number;
  flexHotStreak?: boolean;

  login: string;
  password: string;
  iconUrl?: string;
  notes?: string;
  tags?: string[];
  createdAt: string;
  updatedAt: string;

  /** Last successful Riot API sync (updatedAt is also bumped on edits). */
  lastSyncedAt?: string;
  /** Human-readable reason the last sync failed, cleared on success. */
  lastSyncError?: string;
  /** Origin of the last successful sync: the Riot API or the League client. */
  lastSyncSource?: "riot" | "lcu";
  /** Timestamp (ISO) of the most recent match seen for this account. */
  lastPlayedAt?: string;

  // Rank history (appended on every sync that observes a change)
  rankHistory?: RankSnapshot[];
  flexRankHistory?: RankSnapshot[];

  /** Chat status applied by the app once a one-click login of this account is confirmed. */
  preferredAvailability?: "chat" | "away" | "offline" | "mobile";

  // Auto pick/ban settings (legacy, per-account — global settings live in Electron)
  autoPickBanEnabled?: boolean;
  pickChampionId?: number;
  banChampionId?: number;

  // Decay info (from the League client — only Diamond and above decay)
  soloDecayDays?: number;
  flexDecayDays?: number;
  /** Exact instant solo decay starts, when the client reports one (no estimation needed). */
  soloDecayAt?: string;
  flexDecayAt?: string;
  decayLastUpdated?: string;
}
