import type { RankDivision, RankTier, Region } from "@/types/account";
import type { Role } from "@/types/stats";
import type { TeamId } from "@/lib/team-balancer";

/**
 * The custom game roster: ten friends, a skill rating each, and whatever the League
 * client or the Riot API could tell us about them. Persisted to `customs.json` next to
 * the vault — it holds no credentials, so unlike accounts it is stored in the clear.
 */

export interface CustomPlayer {
  id: string;
  /** Free-form label shown in the UI; defaults to the Riot ID when one is entered. */
  name: string;
  /** "GameName#TAG", used to look the player up. */
  riotId?: string;
  region?: Region;

  /** 1–10 — the only value the balancer reads. */
  rating: number;
  /** "rank" while a rank lookup may still overwrite the rating; "manual" once the user sets it. */
  ratingSource: "manual" | "rank";
  /** Roles the player is willing to take. Empty means fill. */
  roles: Role[];
  /** Pins the player to one side of the next generation. */
  lockedTeam?: TeamId;

  // ---- filled in by a lookup, never typed by hand
  /** Riot API id space. */
  puuid?: string;
  /** League client id space — never comparable to `puuid`. */
  lcuPuuid?: string;
  summonerId?: number;
  summonerLevel?: number;
  rankTier?: RankTier;
  rankDivision?: RankDivision;
  leaguePoints?: number;
  wins?: number;
  losses?: number;
  iconUrl?: string;
  lookedUpAt?: string;
  /** Human-readable reason the last lookup failed, cleared on success. */
  lookupError?: string;
}

export interface CustomsLobbySettings {
  name: string;
  password: string;
  /** Queue id of the custom game mode, as offered by the client for Summoner's Rift. */
  queueId: number;
  spectatorPolicy: string;
  /** Post the generated teams into the lobby chat right after creating it. */
  announceInChat: boolean;
}

export interface CustomsState {
  players: CustomPlayer[];
  lobby: CustomsLobbySettings;
  updatedAt: string;
}

/** One custom game mode the client can start, named by the client itself. */
export interface CustomGameMode {
  queueId: number;
  label: string;
  mapId: number;
  gameMode: string;
}

export interface CustomLobbyCreateRequest {
  name: string;
  password: string;
  queueId: number;
  spectatorPolicy: string;
}

export interface CustomLobbyInvitation {
  toSummonerId?: number;
  toPuuid?: string;
}
