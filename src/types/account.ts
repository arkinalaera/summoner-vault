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
  /** Timestamp (ISO) of the most recent match seen for this account. */
  lastPlayedAt?: string;

  // Rank history (appended on every sync that observes a change)
  rankHistory?: RankSnapshot[];
  flexRankHistory?: RankSnapshot[];

  // Auto pick/ban settings (legacy, per-account — global settings live in Electron)
  autoPickBanEnabled?: boolean;
  pickChampionId?: number;
  banChampionId?: number;

  // Decay info (from LCU API - only for Diamond+)
  soloDecayDays?: number;
  flexDecayDays?: number;
  decayLastUpdated?: string;
}
