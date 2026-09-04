/**
 * Pure helpers that turn raw LCU payloads into the compact, stable shapes sent to the
 * renderer. Every field is optional on the input side: the LCU is not a supported API and
 * its objects change without notice, so nothing here may throw on a missing property.
 */

// ---------------------------------------------------------------- regions

/** Raw `region` values seen in /riotclient/region-locale and platform ids → app Region. */
const REGION_ALIASES = {
  EUW: "EUW",
  EUW1: "EUW",
  EUNE: "EUNE",
  EUN1: "EUNE",
  NA: "NA",
  NA1: "NA",
  KR: "KR",
  BR: "BR",
  BR1: "BR",
  LAN: "LAN",
  LA1: "LAN",
  LAS: "LAS",
  LA2: "LAS",
  OCE: "OCE",
  OC1: "OCE",
  RU: "RU",
  TR: "TR",
  TR1: "TR",
  JP: "JP",
  JP1: "JP",
};

const PLATFORM_BY_REGION = {
  EUW: "EUW1",
  EUNE: "EUN1",
  NA: "NA1",
  KR: "KR",
  BR: "BR1",
  LAN: "LA1",
  LAS: "LA2",
  OCE: "OC1",
  RU: "RU",
  TR: "TR1",
  JP: "JP1",
};

function normalizeRegion(raw) {
  if (!raw || typeof raw !== "string") return null;
  return REGION_ALIASES[raw.trim().toUpperCase()] ?? null;
}

function platformForRegion(region) {
  return PLATFORM_BY_REGION[region] ?? null;
}

// ---------------------------------------------------------------- small utils

const num = (value, fallback = 0) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);
const str = (value) => (typeof value === "string" ? value : "");
const bool = (value) => value === true || value === 1;
const arr = (value) => (Array.isArray(value) ? value : []);

function riotId(gameName, tagLine, fallback = "") {
  const name = str(gameName);
  if (!name) return fallback;
  const tag = str(tagLine);
  return tag ? `${name}#${tag}` : name;
}

// ---------------------------------------------------------------- summoner

function summonerSummary(raw) {
  if (!raw || typeof raw !== "object" || !raw.puuid) return null;
  return {
    puuid: str(raw.puuid),
    summonerId: num(raw.summonerId),
    accountId: num(raw.accountId),
    gameName: str(raw.gameName),
    tagLine: str(raw.tagLine),
    displayName: str(raw.displayName) || str(raw.internalName),
    riotId: riotId(raw.gameName, raw.tagLine, str(raw.displayName)),
    profileIconId: num(raw.profileIconId, 0),
    summonerLevel: num(raw.summonerLevel, 0),
    privacy: str(raw.privacy) || undefined,
  };
}

// ---------------------------------------------------------------- queues / gameflow

function queueSummary(queue) {
  if (!queue || typeof queue !== "object") return null;
  const id = num(queue.id, -1);
  if (id < 0 && !queue.name) return null;
  return {
    id,
    name: str(queue.name),
    shortName: str(queue.shortName),
    gameMode: str(queue.gameMode),
    type: str(queue.type),
    category: str(queue.category),
    isRanked: bool(queue.isRanked),
    isCustom: bool(queue.isCustom) || str(queue.category) === "Custom" || id === 0,
  };
}

function gameflowParticipant(raw) {
  if (!raw || typeof raw !== "object") return null;
  return {
    puuid: str(raw.puuid),
    summonerId: num(raw.summonerId),
    name: riotId(raw.gameName ?? raw.riotIdGameName, raw.tagLine ?? raw.riotIdTagLine, str(raw.summonerName) || str(raw.summonerInternalName)),
    championId: num(raw.championId, 0),
    teamId: num(raw.teamId, 0),
    position: str(raw.selectedPosition) || str(raw.teamParticipantPosition),
    isBot: bool(raw.isBot) || bool(raw.botPlayer),
  };
}

/** Compact view of /lol-gameflow/v1/session. */
function gameflowSummary(session) {
  if (!session || typeof session !== "object") return null;
  const gameData = session.gameData && typeof session.gameData === "object" ? session.gameData : {};
  const queue = queueSummary(gameData.queue);
  const map = session.map && typeof session.map === "object" ? session.map : {};
  const gameClient = session.gameClient && typeof session.gameClient === "object" ? session.gameClient : {};
  const selections = arr(gameData.playerChampionSelections).map((s) => ({
    puuid: str(s?.puuid),
    summonerInternalName: str(s?.summonerInternalName),
    championId: num(s?.championId, 0),
    selectedSkinIndex: num(s?.selectedSkinIndex, 0),
  }));
  return {
    phase: str(session.phase) || "None",
    gameId: num(gameData.gameId, 0),
    gameName: str(gameData.gameName),
    isCustom: bool(gameData.isCustomGame) || !!(queue && queue.isCustom),
    queue,
    mapId: num(map.id, 0),
    mapName: str(map.name),
    gameMode: str(map.gameMode) || (queue ? queue.gameMode : ""),
    platformId: str(map.platformId).toUpperCase() || null,
    gameClientRunning: bool(gameClient.running),
    gameClientVisible: bool(gameClient.visible),
    teamOne: arr(gameData.teamOne).map(gameflowParticipant).filter(Boolean),
    teamTwo: arr(gameData.teamTwo).map(gameflowParticipant).filter(Boolean),
    championSelections: selections,
  };
}

// ---------------------------------------------------------------- lobby

function lobbyMember(raw, localPuuid) {
  if (!raw || typeof raw !== "object") return null;
  const positions = [raw.firstPositionPreference, raw.secondPositionPreference]
    .map(str)
    .filter((p) => p && p !== "UNSELECTED");
  const isBot = bool(raw.isBot);
  return {
    puuid: str(raw.puuid),
    summonerId: num(raw.summonerId),
    name: riotId(raw.gameName, raw.tagLine, str(raw.summonerName) || str(raw.summonerInternalName)) || (isBot ? "Bot" : ""),
    iconId: num(raw.summonerIconId, 0),
    level: num(raw.summonerLevel, 0),
    teamId: num(raw.teamId, 0),
    isLeader: bool(raw.isLeader),
    isSpectator: bool(raw.isSpectator),
    isBot,
    botChampionId: isBot ? num(raw.botChampionId, 0) : 0,
    botDifficulty: isBot ? str(raw.botDifficulty) : "",
    ready: raw.ready === undefined ? true : bool(raw.ready),
    positions,
    isLocal: !!localPuuid && str(raw.puuid) === localPuuid,
  };
}

/** Compact view of /lol-lobby/v2/lobby. */
function lobbySummary(lobby, localPuuid) {
  if (!lobby || typeof lobby !== "object") return null;
  const config = lobby.gameConfig && typeof lobby.gameConfig === "object" ? lobby.gameConfig : {};
  const local = lobby.localMember && typeof lobby.localMember === "object" ? lobby.localMember : null;
  const localId = localPuuid || (local ? str(local.puuid) : "");
  const members = arr(lobby.members).map((m) => lobbyMember(m, localId)).filter(Boolean);
  const isCustom = bool(config.isCustom);
  const team100 = isCustom ? arr(config.customTeam100).map((m) => lobbyMember(m, localId)).filter(Boolean) : [];
  const team200 = isCustom ? arr(config.customTeam200).map((m) => lobbyMember(m, localId)).filter(Boolean) : [];
  const spectators = isCustom ? arr(config.customSpectators).map((m) => lobbyMember(m, localId)).filter(Boolean) : [];
  return {
    partyId: str(lobby.partyId),
    queueId: num(config.queueId, -1),
    gameMode: str(config.gameMode),
    mapId: num(config.mapId, 0),
    pickType: str(config.pickType),
    isCustom,
    customName: str(config.customLobbyName),
    maxTeamSize: num(config.maxTeamSize, 0),
    maxLobbySize: num(config.maxLobbySize, 0),
    canStart: bool(lobby.canStartActivity),
    isLeader: local ? bool(local.isLeader) : false,
    members,
    team100,
    team200,
    spectators,
    invitations: arr(lobby.invitations)
      .map((i) => ({ puuid: str(i?.toPuuid), name: str(i?.toSummonerName), state: str(i?.state) }))
      .filter((i) => i.name || i.puuid),
  };
}

// ---------------------------------------------------------------- champ select

const VISIBLE_NAME_TYPES = new Set(["", "VISIBLE"]);

function champSelectPlayer(raw, localCellId, ally) {
  if (!raw || typeof raw !== "object") return null;
  const nameVisibility = str(raw.nameVisibilityType).toUpperCase();
  const hidden = !VISIBLE_NAME_TYPES.has(nameVisibility) && !raw.gameName;
  const cellId = num(raw.cellId, -1);
  const player = {
    cellId,
    team: num(raw.team, ally ? 1 : 2),
    championId: num(raw.championId, 0),
    pickIntent: num(raw.championPickIntent, 0),
    position: str(raw.assignedPosition).toUpperCase(),
    isLocal: cellId === localCellId,
    isAutofilled: bool(raw.isAutofilled),
  };
  if (ally) {
    // Riot hides identities in ranked champ select — never try to work around it.
    player.puuid = hidden ? "" : str(raw.puuid);
    player.summonerId = hidden ? 0 : num(raw.summonerId);
    player.name = hidden ? "" : riotId(raw.gameName, raw.tagLine, "");
    player.hidden = hidden;
    player.spell1Id = num(raw.spell1Id, 0);
    player.spell2Id = num(raw.spell2Id, 0);
  }
  return player;
}

/** Compact view of /lol-champ-select/v1/session. Enemy identities are never included. */
function champSelectSummary(session) {
  if (!session || typeof session !== "object") return null;
  const timer = session.timer && typeof session.timer === "object" ? session.timer : {};
  const localCellId = num(session.localPlayerCellId, -1);
  const bans = session.bans && typeof session.bans === "object" ? session.bans : {};
  let localAction = null;
  for (const group of arr(session.actions)) {
    for (const action of arr(group)) {
      if (!action || action.actorCellId !== localCellId || action.completed) continue;
      if (action.isInProgress) {
        localAction = { type: str(action.type), id: num(action.id, -1), championId: num(action.championId, 0) };
        break;
      }
    }
    if (localAction) break;
  }
  return {
    gameId: num(session.gameId, 0),
    queueId: num(session.queueId, -1),
    isCustom: bool(session.isCustomGame),
    phase: str(timer.phase) || "",
    timeLeftMs: num(timer.adjustedTimeLeftInPhase, 0),
    totalTimeMs: num(timer.totalTimeInPhase, 0),
    isInfinite: bool(timer.isInfinite),
    localCellId,
    localAction,
    myTeam: arr(session.myTeam).map((p) => champSelectPlayer(p, localCellId, true)).filter(Boolean),
    theirTeam: arr(session.theirTeam).map((p) => champSelectPlayer(p, localCellId, false)).filter(Boolean),
    bans: {
      mine: arr(bans.myTeamBans).map((b) => num(b, 0)).filter((b) => b > 0),
      theirs: arr(bans.theirTeamBans).map((b) => num(b, 0)).filter((b) => b > 0),
    },
    benchChampionIds: arr(session.benchChampions).map((b) => num(b?.championId, 0)).filter((b) => b > 0),
  };
}

// ---------------------------------------------------------------- matchmaking

function readyCheckSummary(raw) {
  if (!raw || typeof raw !== "object") return null;
  const state = str(raw.state);
  if (!state || state === "Invalid") return null;
  return {
    state,
    playerResponse: str(raw.playerResponse) || "None",
    timer: num(raw.timer, 0),
    declinerCount: arr(raw.declinerIds).length,
  };
}

function matchmakingSummary(raw) {
  if (!raw || typeof raw !== "object") return null;
  const searchState = str(raw.searchState);
  if (!searchState || searchState === "Invalid") return null;
  return {
    queueId: num(raw.queueId, -1),
    searchState,
    isInQueue: bool(raw.isCurrentlyInQueue) || searchState === "Searching",
    timeInQueue: num(raw.timeInQueue, 0),
    estimatedQueueTime: num(raw.estimatedQueueTime, 0),
    dodgeState: raw.dodgeData && typeof raw.dodgeData === "object" ? str(raw.dodgeData.state) : "",
  };
}

// ---------------------------------------------------------------- ranked

function rankedEntry(raw) {
  if (!raw || typeof raw !== "object") return null;
  const warnings = raw.warnings && typeof raw.warnings === "object" ? raw.warnings : {};
  const tier = str(raw.tier).toUpperCase();
  return {
    queueType: str(raw.queueType),
    tier: tier && tier !== "NONE" ? tier : "",
    division: str(raw.division) && str(raw.division) !== "NA" ? str(raw.division) : "",
    leaguePoints: num(raw.leaguePoints, 0),
    wins: num(raw.wins, 0),
    losses: num(raw.losses, 0),
    isProvisional: bool(raw.isProvisional),
    provisionalGamesRemaining: num(raw.provisionalGamesRemaining, 0),
    miniSeriesProgress: str(raw.miniSeriesProgress),
    highestTier: str(raw.highestTier).toUpperCase(),
    previousSeasonEndTier: str(raw.previousSeasonEndTier).toUpperCase(),
    previousSeasonEndDivision: str(raw.previousSeasonEndDivision),
    decayDays: typeof warnings.daysUntilDecay === "number" ? warnings.daysUntilDecay : -1,
    decayInMs: typeof warnings.timeUntilInactivityStatusChanges === "number" ? warnings.timeUntilInactivityStatusChanges : -1,
    demotionWarning: num(warnings.demotionWarning, 0),
    displayDecayWarning: bool(warnings.displayDecayWarning),
  };
}

/** Compact view of /lol-ranked/v1/current-ranked-stats and /ranked-stats/{puuid}. */
function rankedSummary(raw) {
  if (!raw || typeof raw !== "object") return null;
  const map = raw.queueMap && typeof raw.queueMap === "object" ? raw.queueMap : {};
  const queues = arr(raw.queues);
  const find = (type) => map[type] ?? queues.find((q) => q && q.queueType === type);
  return {
    solo: rankedEntry(find("RANKED_SOLO_5x5")),
    flex: rankedEntry(find("RANKED_FLEX_SR")),
    highestTier: str(raw.highestCurrentSeasonReachedTierSR).toUpperCase() || undefined,
    fetchedAt: Date.now(),
  };
}

// ---------------------------------------------------------------- end of game

/** Stat keys from the end-of-game block (a flat dictionary of upper-case names). */
function eogStats(stats) {
  const s = stats && typeof stats === "object" ? stats : {};
  const g = (key) => num(s[key], 0);
  const largestMultiKill = g("LARGEST_MULTI_KILL");
  return {
    kills: g("CHAMPIONS_KILLED"),
    deaths: g("NUM_DEATHS"),
    assists: g("ASSISTS"),
    minionsKilled: g("MINIONS_KILLED"),
    neutralMinionsKilled: g("NEUTRAL_MINIONS_KILLED"),
    goldEarned: g("GOLD_EARNED"),
    damageToChampions: g("TOTAL_DAMAGE_DEALT_TO_CHAMPIONS"),
    damageTaken: g("TOTAL_DAMAGE_TAKEN"),
    visionScore: g("VISION_SCORE"),
    wardsPlaced: g("WARD_PLACED"),
    wardsKilled: g("WARD_KILLED"),
    turretsKilled: g("TURRETS_KILLED"),
    largestMultiKill,
    largestKillingSpree: g("LARGEST_KILLING_SPREE"),
    totalHeal: g("TOTAL_HEAL"),
    timeCCingOthers: g("TIME_CCING_OTHERS"),
    level: g("LEVEL"),
    win: g("WIN") === 1,
    earlySurrender: g("GAME_ENDED_IN_EARLY_SURRENDER") === 1,
    teamEarlySurrendered: g("TEAM_EARLY_SURRENDERED") === 1,
    surrendered: g("GAME_ENDED_IN_SURRENDER") === 1,
  };
}

function eogPlayer(raw, teamId) {
  if (!raw || typeof raw !== "object") return null;
  return {
    puuid: str(raw.puuid),
    summonerId: num(raw.summonerId),
    name: riotId(raw.riotIdGameName, raw.riotIdTagLine, str(raw.summonerName)),
    championId: num(raw.championId, 0),
    championName: str(raw.championName),
    teamId: num(raw.teamId, teamId),
    position: (str(raw.detectedTeamPosition) || str(raw.selectedPosition)).toUpperCase(),
    level: num(raw.level, 0),
    items: arr(raw.items).map((i) => num(i, 0)),
    spell1Id: num(raw.spell1Id, 0),
    spell2Id: num(raw.spell2Id, 0),
    profileIconId: num(raw.profileIconId, 0),
    isLocal: bool(raw.isLocalPlayer),
    isBot: bool(raw.botPlayer),
    leaver: bool(raw.leaver),
    stats: eogStats(raw.stats),
  };
}

/** Compact view of /lol-end-of-game/v1/eog-stats-block. */
function endOfGameSummary(raw) {
  if (!raw || typeof raw !== "object") return null;
  const gameId = num(raw.gameId, 0);
  if (!gameId) return null;
  const teams = arr(raw.teams).map((team) => {
    const teamId = num(team?.teamId, 0);
    return {
      teamId,
      isWinningTeam: bool(team?.isWinningTeam),
      isPlayerTeam: bool(team?.isPlayerTeam),
      players: arr(team?.players)
        .map((p) => eogPlayer(p, teamId))
        .filter(Boolean),
    };
  });
  const localFromTeams = teams.flatMap((t) => t.players).find((p) => p.isLocal);
  const local = raw.localPlayer && typeof raw.localPlayer === "object" ? eogPlayer(raw.localPlayer, 0) : null;
  const localPuuid = (local && local.puuid) || (localFromTeams && localFromTeams.puuid) || "";
  const endedAt = num(raw.endOfGameTimestamp, 0) || Date.now();
  const gameLength = num(raw.gameLength, 0);
  return {
    gameId,
    gameLength,
    gameMode: str(raw.gameMode),
    gameType: str(raw.gameType),
    queueType: str(raw.queueType),
    queueId: typeof raw.queueId === "number" ? raw.queueId : undefined,
    ranked: bool(raw.ranked),
    isCustom: str(raw.gameType).toUpperCase() === "CUSTOM_GAME",
    endedAt,
    startedAt: endedAt - gameLength * 1000,
    earlySurrender: bool(raw.gameEndedInEarlySurrender),
    teamEarlySurrendered: bool(raw.teamEarlySurrendered),
    localPuuid,
    localWon: teams.some((t) => t.isPlayerTeam && t.isWinningTeam),
    teams,
  };
}

function masteryUpdateSummary(raw) {
  if (!raw || typeof raw !== "object" || !raw.championId) return null;
  return {
    championId: num(raw.championId, 0),
    grade: str(raw.grade),
    score: num(raw.score, 0),
    pointsGained: num(raw.pointsGained, 0),
    level: num(raw.level, 0),
    hasLeveledUp: bool(raw.hasLeveledUp),
  };
}

// ---------------------------------------------------------------- match history

function matchHistoryParticipantStats(stats) {
  const s = stats && typeof stats === "object" ? stats : {};
  return {
    win: bool(s.win),
    kills: num(s.kills, 0),
    deaths: num(s.deaths, 0),
    assists: num(s.assists, 0),
    totalMinionsKilled: num(s.totalMinionsKilled, 0),
    neutralMinionsKilled: num(s.neutralMinionsKilled, 0),
    goldEarned: num(s.goldEarned, 0),
    totalDamageDealtToChampions: num(s.totalDamageDealtToChampions, 0),
    totalDamageTaken: num(s.totalDamageTaken, 0),
    visionScore: num(s.visionScore, 0),
    largestMultiKill: num(s.largestMultiKill, 0),
    pentaKills: num(s.pentaKills, 0),
    quadraKills: num(s.quadraKills, 0),
    tripleKills: num(s.tripleKills, 0),
    firstBloodKill: bool(s.firstBloodKill),
    gameEndedInEarlySurrender: bool(s.gameEndedInEarlySurrender),
    champLevel: num(s.champLevel, 0),
  };
}

/** Compact view of /lol-match-history/v1/games/{gameId} (identities merged into participants). */
function matchHistoryGameSummary(game) {
  if (!game || typeof game !== "object") return null;
  const gameId = num(game.gameId, 0);
  if (!gameId) return null;
  const identities = new Map();
  for (const identity of arr(game.participantIdentities)) {
    const player = identity && typeof identity.player === "object" ? identity.player : null;
    if (player) identities.set(num(identity.participantId, -1), player);
  }
  const participants = arr(game.participants).map((p) => {
    const participantId = num(p?.participantId, -1);
    const player = identities.get(participantId) || {};
    const timeline = p && typeof p.timeline === "object" ? p.timeline : {};
    return {
      participantId,
      teamId: num(p?.teamId, 0),
      championId: num(p?.championId, 0),
      spell1Id: num(p?.spell1Id, 0),
      spell2Id: num(p?.spell2Id, 0),
      puuid: str(player.puuid),
      summonerId: num(player.summonerId),
      name: riotId(player.gameName, player.tagLine, str(player.summonerName)),
      profileIconId: num(player.profileIcon, 0),
      role: str(timeline.role),
      lane: str(timeline.lane),
      stats: matchHistoryParticipantStats(p?.stats),
    };
  });
  return {
    gameId,
    platformId: str(game.platformId).toUpperCase(),
    gameCreation: num(game.gameCreation, 0),
    gameDuration: num(game.gameDuration, 0),
    queueId: num(game.queueId, 0),
    mapId: num(game.mapId, 0),
    seasonId: num(game.seasonId, 0),
    gameMode: str(game.gameMode),
    gameType: str(game.gameType),
    gameVersion: str(game.gameVersion),
    endOfGameResult: str(game.endOfGameResult),
    teams: arr(game.teams).map((t) => ({ teamId: num(t?.teamId, 0), win: str(t?.win).toLowerCase() === "win" })),
    participants,
  };
}

// ---------------------------------------------------------------- live client data (in game)

function liveGameSummary({ gameStats, playerList, activePlayerName } = {}) {
  const stats = gameStats && typeof gameStats === "object" ? gameStats : null;
  const players = arr(playerList).map((p) => {
    const scores = p && typeof p.scores === "object" ? p.scores : {};
    const id = str(p?.riotId) || riotId(p?.riotIdGameName, p?.riotIdTagLine, str(p?.summonerName));
    return {
      riotId: id,
      name: str(p?.riotIdGameName) || str(p?.summonerName) || id,
      championName: str(p?.championName),
      team: str(p?.team),
      level: num(p?.level, 0),
      isDead: bool(p?.isDead),
      respawnTimer: num(p?.respawnTimer, 0),
      kills: num(scores.kills, 0),
      deaths: num(scores.deaths, 0),
      assists: num(scores.assists, 0),
      creepScore: num(scores.creepScore, 0),
      wardScore: num(scores.wardScore, 0),
      isActive: !!activePlayerName && (id === activePlayerName || str(p?.summonerName) === activePlayerName),
    };
  });
  if (!stats && players.length === 0) return null;
  return {
    gameTime: stats ? num(stats.gameTime, 0) : 0,
    gameMode: stats ? str(stats.gameMode) : "",
    mapName: stats ? str(stats.mapName) : "",
    mapNumber: stats ? num(stats.mapNumber, 0) : 0,
    activePlayerName: str(activePlayerName),
    players,
    fetchedAt: Date.now(),
  };
}

module.exports = {
  normalizeRegion,
  platformForRegion,
  riotId,
  summonerSummary,
  queueSummary,
  gameflowSummary,
  lobbySummary,
  champSelectSummary,
  readyCheckSummary,
  matchmakingSummary,
  rankedSummary,
  rankedEntry,
  endOfGameSummary,
  eogStats,
  masteryUpdateSummary,
  matchHistoryGameSummary,
  liveGameSummary,
};
