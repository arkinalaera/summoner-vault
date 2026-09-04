export type Role = "TOP" | "JUNGLE" | "MIDDLE" | "BOTTOM" | "UTILITY" | "UNKNOWN";

export interface MatchTeammate {
  /** Riot ID (gameName#tagLine) or summoner name fallback */
  name: string;
  championId: number;
  champion: string;
}

/**
 * A compact, immutable summary of one match from the tracked player's point of view.
 * Matches never change once played, so summaries can be cached forever.
 */
export interface MatchSummary {
  matchId: string;
  puuid: string;
  queueId: number;
  queueLabel: string;
  gameMode: string;
  ranked: boolean;

  championId: number;
  champion: string;
  championKey: string;
  role: Role;

  win: boolean;
  remake: boolean;

  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  csPerMin: number;
  gold: number;
  damage: number;
  damageTaken: number;
  visionScore: number;
  /** 0..1 share of the team's kills the player took part in */
  killParticipation: number;
  /** 0..1 share of the team's champion damage */
  damageShare: number;
  largestMultiKill: number;
  pentaKills: number;
  quadraKills: number;
  tripleKills: number;
  firstBlood: boolean;

  /** seconds */
  duration: number;
  /** ms epoch */
  createdAt: number;
  endedAt: number;

  teammates: MatchTeammate[];

  /** Where the summary came from: the Riot API (default) or the League client (LCU). */
  source?: "riot" | "lcu";
}

export interface ChampionMastery {
  championId: number;
  championLevel: number;
  championPoints: number;
  championName: string;
  championKey?: string;
  championIcon?: string;
  lastPlayTime?: number;
}

/** Everything the details panel needs for one account, cached per PUUID. */
export interface AccountStats {
  puuid: string;
  fetchedAt: number;
  matches: MatchSummary[];
  mastery: ChampionMastery[];
  /** true when some match details could not be fetched (rate limit etc.) */
  partial?: boolean;
}
