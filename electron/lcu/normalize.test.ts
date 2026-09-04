import { describe, expect, it } from "vitest";
import {
  champSelectSummary,
  endOfGameSummary,
  gameflowSummary,
  liveGameSummary,
  lobbySummary,
  matchHistoryGameSummary,
  normalizeRegion,
  platformForRegion,
  rankedSummary,
  summonerSummary,
} from "./normalize.cjs";
import { eventNameForPath } from "./socket.cjs";

describe("regions", () => {
  it("maps client region codes and platform ids to app regions", () => {
    expect(normalizeRegion("EUW")).toBe("EUW");
    expect(normalizeRegion("euw1")).toBe("EUW");
    expect(normalizeRegion("LA1")).toBe("LAN");
    expect(normalizeRegion("OC1")).toBe("OCE");
    expect(normalizeRegion("TENCENT")).toBeNull();
    expect(platformForRegion("EUNE")).toBe("EUN1");
    expect(platformForRegion("KR")).toBe("KR");
  });
});

describe("socket event names", () => {
  it("replaces slashes with underscores", () => {
    expect(eventNameForPath("/lol-gameflow/v1/gameflow-phase")).toBe("OnJsonApiEvent_lol-gameflow_v1_gameflow-phase");
    expect(eventNameForPath("*")).toBe("OnJsonApiEvent");
  });
});

describe("summonerSummary", () => {
  it("builds the Riot ID and tolerates missing fields", () => {
    const s = summonerSummary({ puuid: "p1", gameName: "Faker", tagLine: "KR1", summonerLevel: 500, profileIconId: 7 });
    expect(s).toMatchObject({ puuid: "p1", riotId: "Faker#KR1", summonerLevel: 500, profileIconId: 7 });
    expect(summonerSummary({})).toBeNull();
    expect(summonerSummary(null)).toBeNull();
  });
});

describe("gameflowSummary", () => {
  it("extracts queue, custom flag and platform", () => {
    const g = gameflowSummary({
      phase: "InProgress",
      gameData: { gameId: 42, isCustomGame: true, queue: { id: 0, name: "Custom", category: "Custom", gameMode: "CLASSIC" }, teamOne: [{ puuid: "a", championId: 1, teamId: 100 }] },
      map: { id: 11, platformId: "euw1", gameMode: "CLASSIC" },
      gameClient: { running: true, visible: true },
    });
    expect(g).toMatchObject({ phase: "InProgress", gameId: 42, isCustom: true, platformId: "EUW1", gameClientRunning: true });
    expect(g?.queue?.isCustom).toBe(true);
    expect(g?.teamOne[0]).toMatchObject({ puuid: "a", championId: 1 });
  });
});

describe("lobbySummary", () => {
  it("splits custom teams, marks the local member and bots", () => {
    const lobby = lobbySummary(
      {
        partyId: "party",
        canStartActivity: true,
        localMember: { puuid: "me", isLeader: true },
        members: [
          { puuid: "me", gameName: "Me", tagLine: "EUW", summonerLevel: 300, teamId: 100, isLeader: true, firstPositionPreference: "MIDDLE", secondPositionPreference: "UNSELECTED" },
          { puuid: "friend", summonerName: "Friend", teamId: 200 },
        ],
        gameConfig: {
          isCustom: true,
          customLobbyName: "Scrim",
          queueId: 0,
          gameMode: "CLASSIC",
          mapId: 11,
          pickType: "TournamentPickMode",
          customTeam100: [{ puuid: "me", gameName: "Me", tagLine: "EUW", teamId: 100 }],
          customTeam200: [
            { puuid: "friend", summonerName: "Friend", teamId: 200 },
            { isBot: true, botChampionId: 1, botDifficulty: "MEDIUM", teamId: 200 },
          ],
        },
      },
      "me",
    );
    expect(lobby).toMatchObject({ isCustom: true, customName: "Scrim", isLeader: true, canStart: true });
    expect(lobby?.members.map((m) => m.name)).toEqual(["Me#EUW", "Friend"]);
    expect(lobby?.members[0]).toMatchObject({ isLocal: true, positions: ["MIDDLE"] });
    expect(lobby?.team100).toHaveLength(1);
    expect(lobby?.team200[1]).toMatchObject({ isBot: true, botChampionId: 1, name: "Bot" });
  });

  it("returns null for nothing", () => {
    expect(lobbySummary(null, "me")).toBeNull();
  });
});

describe("champSelectSummary", () => {
  it("keeps ally identities only when visible and never exposes the enemy team", () => {
    const cs = champSelectSummary({
      gameId: 7,
      queueId: 420,
      localPlayerCellId: 1,
      timer: { phase: "BAN_PICK", adjustedTimeLeftInPhase: 25000, totalTimeInPhase: 30000 },
      myTeam: [
        { cellId: 0, championId: 103, assignedPosition: "middle", nameVisibilityType: "HIDDEN", obfuscatedPuuid: "x", puuid: "hidden-puuid", team: 1 },
        { cellId: 1, championId: 64, championPickIntent: 0, assignedPosition: "jungle", nameVisibilityType: "VISIBLE", gameName: "Me", tagLine: "EUW", puuid: "me", team: 1, spell1Id: 11, spell2Id: 4 },
      ],
      theirTeam: [{ cellId: 5, championId: 238, gameName: "Enemy", tagLine: "X", puuid: "enemy", team: 2 }],
      actions: [[{ id: 3, actorCellId: 1, type: "pick", completed: false, isInProgress: true, championId: 64 }]],
      bans: { myTeamBans: [1, 2], theirTeamBans: [0, 3], numBans: 10 },
    });
    expect(cs).toMatchObject({ phase: "BAN_PICK", timeLeftMs: 25000, localCellId: 1, localAction: { type: "pick", id: 3 } });
    expect(cs?.myTeam[0]).toMatchObject({ hidden: true, name: "", puuid: "", position: "MIDDLE" });
    expect(cs?.myTeam[1]).toMatchObject({ hidden: false, name: "Me#EUW", puuid: "me", isLocal: true, spell1Id: 11 });
    expect(cs?.theirTeam[0]).toEqual({ cellId: 5, team: 2, championId: 238, pickIntent: 0, position: "", isLocal: false, isAutofilled: false });
    expect(cs?.bans).toEqual({ mine: [1, 2], theirs: [3] });
  });
});

describe("rankedSummary", () => {
  it("reads solo and flex entries with decay warnings", () => {
    const r = rankedSummary({
      queueMap: {
        RANKED_SOLO_5x5: { queueType: "RANKED_SOLO_5x5", tier: "EMERALD", division: "II", leaguePoints: 54, wins: 120, losses: 100, warnings: { daysUntilDecay: 12, timeUntilInactivityStatusChanges: 1000 } },
        RANKED_FLEX_SR: { queueType: "RANKED_FLEX_SR", tier: "NONE", division: "NA", leaguePoints: 0, wins: 0, losses: 0 },
      },
      highestCurrentSeasonReachedTierSR: "EMERALD",
    });
    expect(r?.solo).toMatchObject({ tier: "EMERALD", division: "II", leaguePoints: 54, wins: 120, losses: 100, decayDays: 12, decayInMs: 1000 });
    expect(r?.flex).toMatchObject({ tier: "", division: "", decayDays: -1 });
    expect(r?.highestTier).toBe("EMERALD");
  });
});

describe("endOfGameSummary", () => {
  const raw = {
    gameId: 123,
    gameLength: 1800,
    gameMode: "CLASSIC",
    gameType: "CUSTOM_GAME",
    queueType: "CUSTOM",
    ranked: false,
    endOfGameTimestamp: 1_700_000_000_000,
    gameEndedInEarlySurrender: false,
    localPlayer: { puuid: "me" },
    teams: [
      {
        teamId: 100,
        isWinningTeam: true,
        isPlayerTeam: true,
        players: [
          {
            puuid: "me",
            riotIdGameName: "Me",
            riotIdTagLine: "EUW",
            championId: 103,
            championName: "Ahri",
            detectedTeamPosition: "MIDDLE",
            isLocalPlayer: true,
            level: 18,
            stats: { CHAMPIONS_KILLED: 10, NUM_DEATHS: 2, ASSISTS: 8, MINIONS_KILLED: 200, NEUTRAL_MINIONS_KILLED: 12, GOLD_EARNED: 15000, TOTAL_DAMAGE_DEALT_TO_CHAMPIONS: 30000, TOTAL_DAMAGE_TAKEN: 20000, VISION_SCORE: 30, LARGEST_MULTI_KILL: 3, WIN: 1 },
          },
          { puuid: "mate", summonerName: "Mate", championId: 64, championName: "Lee Sin", stats: { CHAMPIONS_KILLED: 5, WIN: 1 } },
        ],
      },
      { teamId: 200, isWinningTeam: false, isPlayerTeam: false, players: [{ puuid: "enemy", championId: 238, championName: "Zed", stats: { LOSE: 1, NUM_DEATHS: 9 } }] },
    ],
  };

  it("flattens the stats dictionary and computes the result", () => {
    const eog = endOfGameSummary(raw);
    expect(eog).toMatchObject({ gameId: 123, isCustom: true, localPuuid: "me", localWon: true, endedAt: 1_700_000_000_000, startedAt: 1_700_000_000_000 - 1800 * 1000 });
    const me = eog?.teams[0].players[0];
    expect(me).toMatchObject({ name: "Me#EUW", championName: "Ahri", position: "MIDDLE", isLocal: true });
    expect(me?.stats).toMatchObject({ kills: 10, deaths: 2, assists: 8, minionsKilled: 200, neutralMinionsKilled: 12, goldEarned: 15000, damageToChampions: 30000, visionScore: 30, largestMultiKill: 3, win: true });
    expect(eog?.teams[1].players[0].stats.win).toBe(false);
  });

  it("ignores blocks without a game id", () => {
    expect(endOfGameSummary({ teams: [] })).toBeNull();
  });
});

describe("matchHistoryGameSummary", () => {
  it("merges participant identities into participants", () => {
    const game = matchHistoryGameSummary({
      gameId: 99,
      platformId: "euw1",
      gameCreation: 1000,
      gameDuration: 1500,
      queueId: 0,
      gameMode: "CLASSIC",
      gameType: "CUSTOM_GAME",
      teams: [{ teamId: 100, win: "Win" }, { teamId: 200, win: "Fail" }],
      participants: [{ participantId: 1, teamId: 100, championId: 103, stats: { win: true, kills: 3, totalMinionsKilled: 100 }, timeline: { role: "SOLO", lane: "MIDDLE" } }],
      participantIdentities: [{ participantId: 1, player: { puuid: "me", gameName: "Me", tagLine: "EUW" } }],
    });
    expect(game).toMatchObject({ gameId: 99, platformId: "EUW1", queueId: 0, gameType: "CUSTOM_GAME" });
    expect(game?.teams).toEqual([{ teamId: 100, win: true }, { teamId: 200, win: false }]);
    expect(game?.participants[0]).toMatchObject({ puuid: "me", name: "Me#EUW", championId: 103, role: "SOLO", lane: "MIDDLE", stats: { win: true, kills: 3, totalMinionsKilled: 100 } });
  });
});

describe("liveGameSummary", () => {
  it("marks the active player and reads scores", () => {
    const live = liveGameSummary({
      gameStats: { gameTime: 754.2, gameMode: "CLASSIC", mapName: "Map11", mapNumber: 11 },
      playerList: [
        { riotId: "Me#EUW", riotIdGameName: "Me", championName: "Ahri", team: "ORDER", level: 9, isDead: false, scores: { kills: 3, deaths: 1, assists: 2, creepScore: 80, wardScore: 4.5 } },
        { riotId: "Foe#EUW", championName: "Zed", team: "CHAOS", level: 8, isDead: true, respawnTimer: 12, scores: {} },
      ],
      activePlayerName: "Me#EUW",
    });
    expect(live).toMatchObject({ gameTime: 754.2, mapNumber: 11 });
    expect(live?.players[0]).toMatchObject({ isActive: true, kills: 3, creepScore: 80, name: "Me" });
    expect(live?.players[1]).toMatchObject({ isActive: false, isDead: true, respawnTimer: 12 });
    expect(liveGameSummary({})).toBeNull();
  });
});
