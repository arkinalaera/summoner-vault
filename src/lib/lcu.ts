import type { Account, Region } from "@/types/account";
import type { MatchSummary, MatchTeammate, Role } from "@/types/stats";
import type { GameflowPhase, LcuEndOfGame, LcuGameEnded, LcuLobby, LcuLobbyMember, LcuMatch, LcuRanked, LcuSummoner } from "@/types/lcu";
import { queueLabel, type RiotSummonerData } from "@/lib/riot-api";
import { getProfileIconUrl } from "@/lib/ddragon";
import { lpValue } from "@/lib/rank";
import { normalizeDivision, normalizeTier } from "@/lib/riot-api";

/**
 * Pure helpers on top of the League client payloads: phase labels, conversions to the
 * app's own MatchSummary / RiotSummonerData shapes, and vault matching. Kept free of
 * side effects so it can be unit-tested.
 */

export type ChampionMap = Record<number, { name: string; id: string }>;

// ---------------------------------------------------------------- phases

const PHASE_LABEL: Record<string, string> = {
  None: "Idle",
  Lobby: "In lobby",
  Matchmaking: "In queue",
  CheckedIntoTournament: "Tournament check-in",
  ReadyCheck: "Ready check",
  ChampSelect: "Champion select",
  GameStart: "Game starting",
  FailedToLaunch: "Game failed to launch",
  InProgress: "In game",
  Reconnect: "Reconnecting",
  WaitingForStats: "Waiting for stats",
  PreEndOfGame: "Post-game",
  EndOfGame: "Post-game",
  TerminatedInError: "Game ended in error",
};

export function phaseLabel(phase: GameflowPhase | string | undefined): string {
  if (!phase) return PHASE_LABEL.None;
  return PHASE_LABEL[phase] ?? phase.replace(/([a-z])([A-Z])/g, "$1 $2");
}

/** Phases during which the player is busy with a game (queue → post-game). */
export const ACTIVE_PHASES: ReadonlySet<string> = new Set(["Lobby", "Matchmaking", "ReadyCheck", "ChampSelect", "GameStart", "InProgress", "Reconnect", "WaitingForStats", "PreEndOfGame", "EndOfGame"]);

export function isActivePhase(phase: GameflowPhase | string | undefined): boolean {
  return !!phase && ACTIVE_PHASES.has(phase);
}

// ---------------------------------------------------------------- ids & roles

/** Match ids are aligned with match-v5 ("EUW1_1234567890") so LCU and Riot data de-duplicate. */
export function matchIdFor(platformId: string | null | undefined, gameId: number): string {
  const platform = (platformId || "").toUpperCase();
  return platform ? `${platform}_${gameId}` : `LCU_${gameId}`;
}

export function normalizeRole(position: string | undefined): Role {
  switch ((position || "").toUpperCase()) {
    case "TOP":
      return "TOP";
    case "JUNGLE":
      return "JUNGLE";
    case "MIDDLE":
    case "MID":
      return "MIDDLE";
    case "BOTTOM":
    case "BOT":
      return "BOTTOM";
    case "UTILITY":
    case "SUPPORT":
      return "UTILITY";
    default:
      return "UNKNOWN";
  }
}

/** Old match-history timelines only carry lane + role ("BOTTOM" + "DUO_SUPPORT"). */
export function roleFromTimeline(lane: string | undefined, role: string | undefined): Role {
  const l = (lane || "").toUpperCase();
  const r = (role || "").toUpperCase();
  if (l === "BOTTOM" || l === "BOT") return r === "DUO_SUPPORT" || r === "SUPPORT" ? "UTILITY" : "BOTTOM";
  return normalizeRole(l);
}

/** Queue type names (as reported by the client) → match-v5 queue ids. Keys are compared upper-cased. */
const QUEUE_BY_TYPE: Record<string, number> = Object.fromEntries(
  Object.entries({
    CUSTOM: 0,
    CUSTOM_GAME: 0,
    RANKED_SOLO_5x5: 420,
    RANKED_FLEX_SR: 440,
    NORMAL: 430,
    NORMAL_5x5_BLIND_PICK: 430,
    NORMAL_5x5_DRAFT: 400,
    ARAM: 450,
    ARAM_UNRANKED_5x5: 450,
    SWIFTPLAY: 480,
    QUICKPLAY: 490,
    CLASH: 700,
    BOT: 830,
    BOT_5x5: 830,
    URF: 1900,
    ARURF: 900,
    CHERRY: 1700,
    ONEFORALL: 1020,
    NEXUS_BLITZ: 1300,
    ULTBOOK: 1400,
    TUTORIAL: 2000,
  }).map(([key, id]) => [key.toUpperCase(), id]),
);

/** Best-effort queue id for an end-of-game block (customs are always 0). */
export function queueIdFromEog(eog: Pick<LcuEndOfGame, "queueId" | "queueType" | "gameType" | "isCustom">): number {
  if (eog.isCustom || (eog.gameType || "").toUpperCase() === "CUSTOM_GAME") return 0;
  if (typeof eog.queueId === "number" && eog.queueId >= 0) return eog.queueId;
  return QUEUE_BY_TYPE[(eog.queueType || "").toUpperCase()] ?? -1;
}

// ---------------------------------------------------------------- end of game → MatchSummary

function championName(championMap: ChampionMap, championId: number, fallback: string): { name: string; key: string } {
  const champ = championMap[championId];
  return { name: champ?.name ?? (fallback || `Champion ${championId}`), key: champ?.id ?? fallback.replace(/[^A-Za-z]/g, "") };
}

/**
 * Builds one MatchSummary per player of the game whose PUUID is in `targets`
 * (every human player when `targets` is null). Stats come straight from the client's
 * end-of-game block, so custom games are covered too.
 */
export function endOfGameToSummaries(payload: LcuGameEnded, targets: ReadonlySet<string> | null, championMap: ChampionMap): MatchSummary[] {
  const { eog } = payload;
  if (!eog || !eog.gameId) return [];
  const matchId = matchIdFor(payload.platformId, eog.gameId);
  const queueId = queueIdFromEog(eog);
  const duration = Math.max(0, Math.round(eog.gameLength));
  const minutes = Math.max(1, duration / 60);
  const gameRemake = eog.earlySurrender || eog.teamEarlySurrendered || (duration > 0 && duration < 240);
  const out: MatchSummary[] = [];

  for (const team of eog.teams) {
    const teamKills = team.players.reduce((s, p) => s + p.stats.kills, 0);
    const teamDamage = team.players.reduce((s, p) => s + p.stats.damageToChampions, 0);
    for (const player of team.players) {
      if (player.isBot || !player.puuid) continue;
      if (targets && !targets.has(player.puuid)) continue;
      const s = player.stats;
      const champ = championName(championMap, player.championId, player.championName);
      const cs = s.minionsKilled + s.neutralMinionsKilled;
      const teammates: MatchTeammate[] = team.players
        .filter((p) => p !== player)
        .map((p) => {
          const c = championName(championMap, p.championId, p.championName);
          return { name: p.isBot ? "" : p.name, championId: p.championId, champion: c.name };
        });
      out.push({
        matchId,
        puuid: player.puuid,
        queueId,
        queueLabel: queueLabel(queueId, eog.gameMode),
        gameMode: eog.gameMode,
        ranked: queueId === 420 || queueId === 440,
        championId: player.championId,
        champion: champ.name,
        championKey: champ.key,
        role: normalizeRole(player.position),
        win: team.isWinningTeam || (!eog.teams.some((t) => t.isWinningTeam) && s.win),
        remake: gameRemake || s.earlySurrender || s.teamEarlySurrendered,
        kills: s.kills,
        deaths: s.deaths,
        assists: s.assists,
        cs,
        csPerMin: Math.round((cs / minutes) * 10) / 10,
        gold: s.goldEarned,
        damage: s.damageToChampions,
        damageTaken: s.damageTaken,
        visionScore: s.visionScore,
        killParticipation: teamKills > 0 ? Math.min(1, (s.kills + s.assists) / teamKills) : 0,
        damageShare: teamDamage > 0 ? Math.min(1, s.damageToChampions / teamDamage) : 0,
        largestMultiKill: s.largestMultiKill,
        // The block only reports the largest multi-kill; counts are a lower bound.
        pentaKills: s.largestMultiKill >= 5 ? 1 : 0,
        quadraKills: s.largestMultiKill === 4 ? 1 : 0,
        tripleKills: s.largestMultiKill === 3 ? 1 : 0,
        firstBlood: false,
        duration,
        createdAt: eog.startedAt,
        endedAt: eog.endedAt,
        teammates,
        source: "lcu",
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- match history → MatchSummary

export function lcuMatchToSummary(match: LcuMatch, puuid: string, championMap: ChampionMap): MatchSummary | null {
  const me = match.participants.find((p) => p.puuid === puuid);
  if (!me) return null;
  const team = match.participants.filter((p) => p.teamId === me.teamId);
  const teamKills = team.reduce((s, p) => s + p.stats.kills, 0);
  const teamDamage = team.reduce((s, p) => s + p.stats.totalDamageDealtToChampions, 0);
  const duration = Math.max(0, Math.round(match.gameDuration));
  const minutes = Math.max(1, duration / 60);
  const champ = championName(championMap, me.championId, "");
  const cs = me.stats.totalMinionsKilled + me.stats.neutralMinionsKilled;
  const queueId = (match.gameType || "").toUpperCase() === "CUSTOM_GAME" ? 0 : match.queueId;
  const teamWin = match.teams.find((t) => t.teamId === me.teamId)?.win;
  return {
    matchId: matchIdFor(match.platformId, match.gameId),
    puuid,
    queueId,
    queueLabel: queueLabel(queueId, match.gameMode),
    gameMode: match.gameMode,
    ranked: queueId === 420 || queueId === 440,
    championId: me.championId,
    champion: champ.name,
    championKey: champ.key,
    role: roleFromTimeline(me.lane, me.role),
    win: teamWin ?? me.stats.win,
    remake: me.stats.gameEndedInEarlySurrender || (duration > 0 && duration < 240),
    kills: me.stats.kills,
    deaths: me.stats.deaths,
    assists: me.stats.assists,
    cs,
    csPerMin: Math.round((cs / minutes) * 10) / 10,
    gold: me.stats.goldEarned,
    damage: me.stats.totalDamageDealtToChampions,
    damageTaken: me.stats.totalDamageTaken,
    visionScore: me.stats.visionScore,
    killParticipation: teamKills > 0 ? Math.min(1, (me.stats.kills + me.stats.assists) / teamKills) : 0,
    damageShare: teamDamage > 0 ? Math.min(1, me.stats.totalDamageDealtToChampions / teamDamage) : 0,
    largestMultiKill: me.stats.largestMultiKill,
    pentaKills: me.stats.pentaKills,
    quadraKills: me.stats.quadraKills,
    tripleKills: me.stats.tripleKills,
    firstBlood: me.stats.firstBloodKill,
    duration,
    createdAt: match.gameCreation,
    endedAt: match.gameCreation + duration * 1000,
    teammates: team
      .filter((p) => p.puuid !== puuid)
      .map((p) => ({ name: p.name, championId: p.championId, champion: championName(championMap, p.championId, "").name })),
    source: "lcu",
  };
}

// ---------------------------------------------------------------- ranked → RiotSummonerData

/** Shapes client data like a Riot API sync so `applyRiotData` can be reused as-is. */
export function rankedToRiotData(summoner: LcuSummoner, ranked: LcuRanked | null): RiotSummonerData {
  const solo = ranked?.solo ?? null;
  const flex = ranked?.flex ?? null;
  const soloTier = solo?.tier ? normalizeTier(solo.tier) : "Unranked";
  const flexTier = flex?.tier ? normalizeTier(flex.tier) : "Unranked";
  return {
    puuid: summoner.puuid,
    summonerName: summoner.riotId,
    summonerLevel: summoner.summonerLevel,
    iconUrl: getProfileIconUrl(summoner.profileIconId),

    soloRankTier: soloTier === "Unranked" ? "Unranked" : soloTier.toUpperCase(),
    soloRankDivision: soloTier === "Unranked" ? undefined : normalizeDivision(solo?.division),
    soloGamesCount: (solo?.wins ?? 0) + (solo?.losses ?? 0),
    soloLeaguePoints: solo?.leaguePoints ?? 0,
    soloWins: solo?.wins ?? 0,
    soloLosses: solo?.losses ?? 0,
    soloHotStreak: false,
    soloVeteran: false,
    soloFreshBlood: false,
    soloInactive: !!solo?.displayDecayWarning,

    flexRankTier: flexTier === "Unranked" ? "Unranked" : flexTier.toUpperCase(),
    flexRankDivision: flexTier === "Unranked" ? undefined : normalizeDivision(flex?.division),
    flexGamesCount: (flex?.wins ?? 0) + (flex?.losses ?? 0),
    flexLeaguePoints: flex?.leaguePoints ?? 0,
    flexWins: flex?.wins ?? 0,
    flexLosses: flex?.losses ?? 0,
    flexHotStreak: false,
  };
}

/** LP difference (absolute ladder scale) between an account's stored solo rank and a client ranked entry. */
export function soloLpChange(account: Pick<Account, "rankTier" | "rankDivision" | "leaguePoints">, ranked: LcuRanked | null): number | null {
  const solo = ranked?.solo;
  if (!solo || !solo.tier) return null;
  const before = lpValue(account.rankTier, account.rankDivision, account.leaguePoints ?? 0);
  const after = lpValue(normalizeTier(solo.tier), normalizeDivision(solo.division), solo.leaguePoints);
  if (before < 0 || after < 0) return null;
  return after - before;
}

// ---------------------------------------------------------------- vault matching

export function canUseLcuFor(account: Pick<Account, "region">, clientRegion: Region | null | undefined): boolean {
  return !!clientRegion && account.region === clientRegion;
}

function nameKey(value: string | undefined): string {
  return (value || "").trim().toLowerCase();
}

/**
 * Finds the vault account for a player, by PUUID first, then by Riot ID (or bare game name).
 *
 * A PUUID is checked against both spaces the app sees (Riot API and League client) and a
 * mismatch never rules an account out — the two ids of the same account look nothing alike.
 */
export function findVaultAccount(accounts: readonly Account[], player: { puuid?: string; name?: string }): Account | undefined {
  if (player.puuid) {
    const byPuuid = accounts.find((a) => (a.puuid && a.puuid === player.puuid) || (a.lcuPuuid && a.lcuPuuid === player.puuid));
    if (byPuuid) return byPuuid;
  }
  const name = nameKey(player.name);
  if (!name) return undefined;
  return accounts.find((a) => {
    const stored = nameKey(a.summonerName);
    if (stored === name) return true;
    // "Name#TAG" vs "Name" (old summoner names or names without a tag)
    return !name.includes("#") && stored.split("#")[0] === name;
  });
}

/**
 * The key an account's cached statistics live under. Matches read from the client come back
 * with the client's PUUID, so they are re-keyed to this one to sit next to the Riot API's.
 */
export function statsKey(account: Pick<Account, "id" | "puuid" | "lcuPuuid">): string {
  return account.puuid ?? account.lcuPuuid ?? account.id;
}

export interface LobbyMemberMatch {
  member: LcuLobbyMember;
  account: Account | undefined;
}

/** Every human lobby member with the vault account it corresponds to, if any. */
export function matchLobbyMembers(lobby: LcuLobby | null, accounts: readonly Account[]): LobbyMemberMatch[] {
  if (!lobby) return [];
  const pool = lobby.isCustom && (lobby.team100.length || lobby.team200.length) ? [...lobby.team100, ...lobby.team200] : lobby.members;
  const seen = new Set<string>();
  const out: LobbyMemberMatch[] = [];
  for (const member of pool) {
    const key = member.puuid || member.name;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ member, account: member.isBot ? undefined : findVaultAccount(accounts, member) });
  }
  return out;
}

// ---------------------------------------------------------------- toasts

export interface GameEndDescription {
  title: string;
  description: string;
}

export function describeGameEnd(summary: MatchSummary, lpChange: number | null): GameEndDescription {
  const result = summary.remake ? "Remake" : summary.win ? "Victory" : "Defeat";
  const minutes = Math.round(summary.duration / 60);
  const parts = [`${summary.queueLabel} · ${minutes} min`];
  if (lpChange !== null && summary.ranked) parts.push(`${lpChange > 0 ? "+" : ""}${lpChange} LP`);
  return {
    title: `${result} as ${summary.champion} · ${summary.kills}/${summary.deaths}/${summary.assists}`,
    description: parts.join(" · "),
  };
}
