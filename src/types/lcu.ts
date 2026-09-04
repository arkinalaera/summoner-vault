import type { Region } from "@/types/account";

/**
 * Payloads exchanged with the main process' League Client (LCU) layer.
 * They mirror the shapes produced by electron/lcu/normalize.cjs — every optional field
 * may be missing because the LCU is not a supported API and changes without notice.
 */

export type LcuConnectionState = "disconnected" | "connecting" | "connected";

export type GameflowPhase =
  | "None"
  | "Lobby"
  | "Matchmaking"
  | "CheckedIntoTournament"
  | "ReadyCheck"
  | "ChampSelect"
  | "GameStart"
  | "FailedToLaunch"
  | "InProgress"
  | "Reconnect"
  | "WaitingForStats"
  | "PreEndOfGame"
  | "EndOfGame"
  | "TerminatedInError"
  | (string & {});

export interface LcuSummoner {
  puuid: string;
  summonerId: number;
  accountId: number;
  gameName: string;
  tagLine: string;
  displayName: string;
  /** "Name#TAG" (or the display name on very old clients) */
  riotId: string;
  profileIconId: number;
  summonerLevel: number;
  privacy?: string;
}

export interface LcuPatchState {
  action: string;
  isUpToDate: boolean;
  isUpdateAvailable: boolean;
  percentPatched: number;
}

export interface LcuStatus {
  state: LcuConnectionState;
  /** true when Riot's policy forbids League Client apps for this region (Korea) */
  restricted: boolean;
  clientRunning: boolean;
  loggedIn: boolean;
  summoner: LcuSummoner | null;
  region: Region | null;
  rawRegion: string;
  platformId: string | null;
  locale: string;
  loginState: string;
  patch: LcuPatchState | null;
  source: "lockfile" | "process" | null;
  port: number | null;
  wsConnected: boolean;
  tlsMode: "verified" | "insecure";
  lastError: string | null;
  updatedAt: number;
}

export interface LcuQueue {
  id: number;
  name: string;
  shortName: string;
  gameMode: string;
  type: string;
  category: string;
  isRanked: boolean;
  isCustom: boolean;
}

export interface LcuGameflowParticipant {
  puuid: string;
  summonerId: number;
  name: string;
  championId: number;
  teamId: number;
  position: string;
  isBot: boolean;
}

export interface LcuGameflow {
  phase: GameflowPhase;
  gameId: number;
  gameName: string;
  isCustom: boolean;
  queue: LcuQueue | null;
  mapId: number;
  mapName: string;
  gameMode: string;
  platformId: string | null;
  gameClientRunning: boolean;
  gameClientVisible: boolean;
  teamOne: LcuGameflowParticipant[];
  teamTwo: LcuGameflowParticipant[];
  championSelections: { puuid: string; summonerInternalName: string; championId: number; selectedSkinIndex: number }[];
}

export interface LcuLobbyMember {
  puuid: string;
  summonerId: number;
  name: string;
  iconId: number;
  level: number;
  teamId: number;
  isLeader: boolean;
  isSpectator: boolean;
  isBot: boolean;
  botChampionId: number;
  botDifficulty: string;
  ready: boolean;
  positions: string[];
  isLocal: boolean;
}

export interface LcuLobby {
  partyId: string;
  queueId: number;
  gameMode: string;
  mapId: number;
  pickType: string;
  isCustom: boolean;
  customName: string;
  maxTeamSize: number;
  maxLobbySize: number;
  canStart: boolean;
  isLeader: boolean;
  members: LcuLobbyMember[];
  team100: LcuLobbyMember[];
  team200: LcuLobbyMember[];
  spectators: LcuLobbyMember[];
  invitations: { puuid: string; name: string; state: string }[];
}

export interface LcuChampSelectPlayer {
  cellId: number;
  team: number;
  championId: number;
  pickIntent: number;
  position: string;
  isLocal: boolean;
  isAutofilled: boolean;
  // Allies only — and only when the client makes the identity visible
  puuid?: string;
  summonerId?: number;
  name?: string;
  hidden?: boolean;
  spell1Id?: number;
  spell2Id?: number;
}

export interface LcuChampSelect {
  gameId: number;
  queueId: number;
  isCustom: boolean;
  phase: string;
  timeLeftMs: number;
  totalTimeMs: number;
  isInfinite: boolean;
  localCellId: number;
  localAction: { type: string; id: number; championId: number } | null;
  myTeam: LcuChampSelectPlayer[];
  theirTeam: LcuChampSelectPlayer[];
  bans: { mine: number[]; theirs: number[] };
  benchChampionIds: number[];
}

export interface LcuMatchmaking {
  queueId: number;
  searchState: string;
  isInQueue: boolean;
  timeInQueue: number;
  estimatedQueueTime: number;
  dodgeState: string;
}

export interface LcuReadyCheck {
  state: string;
  playerResponse: string;
  timer: number;
  declinerCount: number;
}

export interface LcuActivity {
  phase: GameflowPhase;
  gameflow: LcuGameflow | null;
  lobby: LcuLobby | null;
  champSelect: LcuChampSelect | null;
  matchmaking: LcuMatchmaking | null;
  readyCheck: LcuReadyCheck | null;
  updatedAt: number;
}

export interface LcuRankedEntry {
  queueType: string;
  /** upper-case tier ("EMERALD") or "" when unranked */
  tier: string;
  division: string;
  leaguePoints: number;
  wins: number;
  losses: number;
  isProvisional: boolean;
  provisionalGamesRemaining: number;
  miniSeriesProgress: string;
  highestTier: string;
  previousSeasonEndTier: string;
  previousSeasonEndDivision: string;
  /** -1 when the queue does not decay */
  decayDays: number;
  decayInMs: number;
  demotionWarning: number;
  displayDecayWarning: boolean;
}

export interface LcuRanked {
  solo: LcuRankedEntry | null;
  flex: LcuRankedEntry | null;
  highestTier?: string;
  fetchedAt: number;
}

export interface LcuEogStats {
  kills: number;
  deaths: number;
  assists: number;
  minionsKilled: number;
  neutralMinionsKilled: number;
  goldEarned: number;
  damageToChampions: number;
  damageTaken: number;
  visionScore: number;
  wardsPlaced: number;
  wardsKilled: number;
  turretsKilled: number;
  largestMultiKill: number;
  largestKillingSpree: number;
  totalHeal: number;
  timeCCingOthers: number;
  level: number;
  win: boolean;
  earlySurrender: boolean;
  teamEarlySurrendered: boolean;
  surrendered: boolean;
}

export interface LcuEogPlayer {
  puuid: string;
  summonerId: number;
  name: string;
  championId: number;
  championName: string;
  teamId: number;
  position: string;
  level: number;
  items: number[];
  spell1Id: number;
  spell2Id: number;
  profileIconId: number;
  isLocal: boolean;
  isBot: boolean;
  leaver: boolean;
  stats: LcuEogStats;
}

export interface LcuEogTeam {
  teamId: number;
  isWinningTeam: boolean;
  isPlayerTeam: boolean;
  players: LcuEogPlayer[];
}

export interface LcuEndOfGame {
  gameId: number;
  /** seconds */
  gameLength: number;
  gameMode: string;
  gameType: string;
  queueType: string;
  queueId?: number;
  ranked: boolean;
  isCustom: boolean;
  /** ms epoch */
  endedAt: number;
  startedAt: number;
  earlySurrender: boolean;
  teamEarlySurrendered: boolean;
  localPuuid: string;
  localWon: boolean;
  teams: LcuEogTeam[];
}

export interface LcuMasteryUpdate {
  championId: number;
  grade: string;
  score: number;
  pointsGained: number;
  level: number;
  hasLeveledUp: boolean;
}

export interface LcuGameEnded {
  eog: LcuEndOfGame;
  ranked: LcuRanked | null;
  mastery: LcuMasteryUpdate | null;
  platformId: string | null;
  region: Region | null;
  localPuuid: string;
  capturedAt: number;
  trigger: string;
}

export interface LcuLivePlayer {
  riotId: string;
  name: string;
  championName: string;
  /** "ORDER" (blue) | "CHAOS" (red) */
  team: string;
  level: number;
  isDead: boolean;
  respawnTimer: number;
  kills: number;
  deaths: number;
  assists: number;
  creepScore: number;
  wardScore: number;
  isActive: boolean;
}

export interface LcuLiveGame {
  /** seconds */
  gameTime: number;
  gameMode: string;
  mapName: string;
  mapNumber: number;
  activePlayerName: string;
  players: LcuLivePlayer[];
  fetchedAt: number;
}

export interface LcuSettings {
  captureGames: boolean;
  liveGame: boolean;
  notifyGameEnd: boolean;
}

export interface LcuMatchParticipantStats {
  win: boolean;
  kills: number;
  deaths: number;
  assists: number;
  totalMinionsKilled: number;
  neutralMinionsKilled: number;
  goldEarned: number;
  totalDamageDealtToChampions: number;
  totalDamageTaken: number;
  visionScore: number;
  largestMultiKill: number;
  pentaKills: number;
  quadraKills: number;
  tripleKills: number;
  firstBloodKill: boolean;
  gameEndedInEarlySurrender: boolean;
  champLevel: number;
}

export interface LcuMatchParticipant {
  participantId: number;
  teamId: number;
  championId: number;
  spell1Id: number;
  spell2Id: number;
  puuid: string;
  summonerId: number;
  name: string;
  profileIconId: number;
  role: string;
  lane: string;
  stats: LcuMatchParticipantStats;
}

/** A game from the client's match history (/lol-match-history), all participants included. */
export interface LcuMatch {
  gameId: number;
  platformId: string;
  /** ms epoch */
  gameCreation: number;
  /** seconds */
  gameDuration: number;
  queueId: number;
  mapId: number;
  seasonId: number;
  gameMode: string;
  gameType: string;
  gameVersion: string;
  endOfGameResult: string;
  teams: { teamId: number; win: boolean }[];
  participants: LcuMatchParticipant[];
}

export interface LcuLookupResult {
  summoner: LcuSummoner | null;
  region: Region | null;
  platformId: string | null;
}

export interface LcuRankedStatsResult extends LcuLookupResult {
  ranked: LcuRanked | null;
}

export interface LcuMatchHistoryResult {
  games: LcuMatch[];
  platformId: string | null;
  region: Region | null;
}

export interface LcuMasteryEntry {
  championId: number;
  championLevel: number;
  championPoints: number;
  lastPlayTime?: number;
}
