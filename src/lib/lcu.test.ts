import { describe, expect, it } from "vitest";
import type { Account } from "@/types/account";
import type { LcuGameEnded, LcuLobby, LcuMatch, LcuRanked, LcuSummoner } from "@/types/lcu";
import {
  canUseLcuFor,
  describeGameEnd,
  endOfGameToSummaries,
  findVaultAccount,
  lcuMatchToSummary,
  matchIdFor,
  matchLobbyMembers,
  phaseLabel,
  queueIdFromEog,
  rankedToRiotData,
  roleFromTimeline,
  soloLpChange,
} from "./lcu";

const championMap = { 103: { name: "Ahri", id: "Ahri" }, 64: { name: "Lee Sin", id: "LeeSin" }, 238: { name: "Zed", id: "Zed" } };

function stats(overrides: Partial<LcuGameEnded["eog"]["teams"][number]["players"][number]["stats"]> = {}) {
  return {
    kills: 0,
    deaths: 0,
    assists: 0,
    minionsKilled: 0,
    neutralMinionsKilled: 0,
    goldEarned: 0,
    damageToChampions: 0,
    damageTaken: 0,
    visionScore: 0,
    wardsPlaced: 0,
    wardsKilled: 0,
    turretsKilled: 0,
    largestMultiKill: 0,
    largestKillingSpree: 0,
    totalHeal: 0,
    timeCCingOthers: 0,
    level: 18,
    win: false,
    earlySurrender: false,
    teamEarlySurrendered: false,
    surrendered: false,
    ...overrides,
  };
}

function player(overrides: Partial<LcuGameEnded["eog"]["teams"][number]["players"][number]>) {
  return {
    puuid: "",
    summonerId: 0,
    name: "",
    championId: 0,
    championName: "",
    teamId: 100,
    position: "",
    level: 18,
    items: [],
    spell1Id: 0,
    spell2Id: 0,
    profileIconId: 0,
    isLocal: false,
    isBot: false,
    leaver: false,
    stats: stats(),
    ...overrides,
  };
}

const gameEnded: LcuGameEnded = {
  platformId: "EUW1",
  region: "EUW",
  localPuuid: "me",
  capturedAt: 0,
  trigger: "test",
  ranked: null,
  mastery: null,
  eog: {
    gameId: 555,
    gameLength: 1800,
    gameMode: "CLASSIC",
    gameType: "CUSTOM_GAME",
    queueType: "CUSTOM",
    ranked: false,
    isCustom: true,
    endedAt: 2_000_000,
    startedAt: 2_000_000 - 1800 * 1000,
    earlySurrender: false,
    teamEarlySurrendered: false,
    localPuuid: "me",
    localWon: true,
    teams: [
      {
        teamId: 100,
        isWinningTeam: true,
        isPlayerTeam: true,
        players: [
          player({ puuid: "me", name: "Me#EUW", championId: 103, championName: "Ahri", position: "MIDDLE", isLocal: true, stats: stats({ kills: 10, deaths: 2, assists: 8, minionsKilled: 200, neutralMinionsKilled: 10, goldEarned: 15000, damageToChampions: 30000, damageTaken: 20000, visionScore: 30, largestMultiKill: 3, win: true }) }),
          player({ puuid: "mate", name: "Mate#EUW", championId: 64, championName: "Lee Sin", position: "JUNGLE", stats: stats({ kills: 5, assists: 10, damageToChampions: 10000, win: true }) }),
          player({ isBot: true, name: "Bot", championId: 238, championName: "Zed" }),
        ],
      },
      {
        teamId: 200,
        isWinningTeam: false,
        isPlayerTeam: false,
        players: [player({ puuid: "enemy", name: "Enemy#EUW", championId: 238, championName: "Zed", teamId: 200, stats: stats({ deaths: 15 }) })],
      },
    ],
  },
};

describe("phaseLabel / ids", () => {
  it("labels known phases and humanises unknown ones", () => {
    expect(phaseLabel("ChampSelect")).toBe("Champion select");
    expect(phaseLabel(undefined)).toBe("Idle");
    expect(phaseLabel("SomethingNew")).toBe("Something New");
  });

  it("aligns match ids with match-v5", () => {
    expect(matchIdFor("euw1", 42)).toBe("EUW1_42");
    expect(matchIdFor(null, 42)).toBe("LCU_42");
  });

  it("maps queue types and treats customs as queue 0", () => {
    expect(queueIdFromEog({ queueType: "RANKED_SOLO_5x5", gameType: "MATCHED_GAME", isCustom: false })).toBe(420);
    expect(queueIdFromEog({ queueType: "NORMAL", gameType: "CUSTOM_GAME", isCustom: false })).toBe(0);
    expect(queueIdFromEog({ queueId: 450, queueType: "", gameType: "", isCustom: false })).toBe(450);
    expect(queueIdFromEog({ queueType: "WEIRD", gameType: "", isCustom: false })).toBe(-1);
  });

  it("derives roles from old timelines", () => {
    expect(roleFromTimeline("BOTTOM", "DUO_SUPPORT")).toBe("UTILITY");
    expect(roleFromTimeline("BOTTOM", "DUO_CARRY")).toBe("BOTTOM");
    expect(roleFromTimeline("JUNGLE", "NONE")).toBe("JUNGLE");
    expect(roleFromTimeline("", "")).toBe("UNKNOWN");
  });
});

describe("endOfGameToSummaries", () => {
  it("builds a summary for every targeted human player with team-relative stats", () => {
    const list = endOfGameToSummaries(gameEnded, new Set(["me", "mate", "enemy"]), championMap);
    expect(list.map((m) => m.puuid)).toEqual(["me", "mate", "enemy"]);
    const me = list[0];
    expect(me).toMatchObject({ matchId: "EUW1_555", queueId: 0, queueLabel: "Custom", champion: "Ahri", championKey: "Ahri", role: "MIDDLE", win: true, remake: false, kills: 10, deaths: 2, assists: 8, cs: 210, csPerMin: 7, duration: 1800, source: "lcu" });
    // (10 + 8) / 15 team kills > 1 → clamped
    expect(me.killParticipation).toBeCloseTo(1, 5);
    expect(me.damageShare).toBeCloseTo(30000 / 40000, 5);
    expect(me.tripleKills).toBe(1);
    expect(me.teammates.map((t) => t.champion)).toEqual(["Lee Sin", "Zed"]);
    expect(list[2].win).toBe(false);
  });

  it("skips bots and players outside the target set", () => {
    const list = endOfGameToSummaries(gameEnded, new Set(["mate"]), championMap);
    expect(list).toHaveLength(1);
    expect(list[0].puuid).toBe("mate");
    expect(endOfGameToSummaries(gameEnded, null, championMap)).toHaveLength(3);
  });

  it("flags remakes", () => {
    const remake = { ...gameEnded, eog: { ...gameEnded.eog, gameLength: 200 } };
    expect(endOfGameToSummaries(remake, new Set(["me"]), championMap)[0].remake).toBe(true);
  });
});

describe("lcuMatchToSummary", () => {
  const match: LcuMatch = {
    gameId: 99,
    platformId: "EUW1",
    gameCreation: 1_000_000,
    gameDuration: 1500,
    queueId: 420,
    mapId: 11,
    seasonId: 0,
    gameMode: "CLASSIC",
    gameType: "MATCHED_GAME",
    gameVersion: "14.1",
    endOfGameResult: "GameComplete",
    teams: [
      { teamId: 100, win: true },
      { teamId: 200, win: false },
    ],
    participants: [
      { participantId: 1, teamId: 100, championId: 103, spell1Id: 4, spell2Id: 14, puuid: "me", summonerId: 1, name: "Me#EUW", profileIconId: 1, role: "SOLO", lane: "MIDDLE", stats: { win: true, kills: 4, deaths: 1, assists: 6, totalMinionsKilled: 150, neutralMinionsKilled: 0, goldEarned: 12000, totalDamageDealtToChampions: 20000, totalDamageTaken: 9000, visionScore: 20, largestMultiKill: 2, pentaKills: 0, quadraKills: 0, tripleKills: 0, firstBloodKill: true, gameEndedInEarlySurrender: false, champLevel: 16 } },
      { participantId: 2, teamId: 100, championId: 64, spell1Id: 11, spell2Id: 4, puuid: "mate", summonerId: 2, name: "Mate#EUW", profileIconId: 1, role: "NONE", lane: "JUNGLE", stats: { win: true, kills: 6, deaths: 3, assists: 4, totalMinionsKilled: 30, neutralMinionsKilled: 120, goldEarned: 11000, totalDamageDealtToChampions: 20000, totalDamageTaken: 15000, visionScore: 25, largestMultiKill: 1, pentaKills: 0, quadraKills: 0, tripleKills: 0, firstBloodKill: false, gameEndedInEarlySurrender: false, champLevel: 15 } },
    ],
  };

  it("converts a client match into the app's summary", () => {
    const summary = lcuMatchToSummary(match, "me", championMap);
    expect(summary).toMatchObject({ matchId: "EUW1_99", queueId: 420, ranked: true, champion: "Ahri", role: "MIDDLE", win: true, kills: 4, cs: 150, csPerMin: 6, firstBlood: true, createdAt: 1_000_000, endedAt: 1_000_000 + 1500 * 1000, source: "lcu" });
    expect(summary?.killParticipation).toBeCloseTo(1, 5);
    expect(summary?.damageShare).toBeCloseTo(0.5, 5);
    expect(summary?.teammates).toEqual([{ name: "Mate#EUW", championId: 64, champion: "Lee Sin" }]);
  });

  it("returns null when the player is not in the game", () => {
    expect(lcuMatchToSummary(match, "nobody", championMap)).toBeNull();
  });
});

describe("rankedToRiotData / soloLpChange", () => {
  const summoner: LcuSummoner = { puuid: "me", summonerId: 1, accountId: 1, gameName: "Me", tagLine: "EUW", displayName: "Me", riotId: "Me#EUW", profileIconId: 29, summonerLevel: 300 };
  const ranked: LcuRanked = {
    solo: { queueType: "RANKED_SOLO_5x5", tier: "EMERALD", division: "II", leaguePoints: 72, wins: 121, losses: 100, isProvisional: false, provisionalGamesRemaining: 0, miniSeriesProgress: "", highestTier: "EMERALD", previousSeasonEndTier: "", previousSeasonEndDivision: "", decayDays: 20, decayInMs: 0, demotionWarning: 0, displayDecayWarning: false },
    flex: null,
    fetchedAt: 0,
  };

  it("shapes client data like a Riot sync", () => {
    const riot = rankedToRiotData(summoner, ranked);
    expect(riot).toMatchObject({ puuid: "me", summonerName: "Me#EUW", summonerLevel: 300, soloRankTier: "EMERALD", soloRankDivision: "II", soloLeaguePoints: 72, soloWins: 121, soloLosses: 100, soloGamesCount: 221, flexRankTier: "Unranked", flexRankDivision: undefined });
    expect(riot.iconUrl).toContain("/profileicon/29.png");
  });

  it("computes the LP delta on the ladder scale", () => {
    expect(soloLpChange({ rankTier: "Emerald", rankDivision: "II", leaguePoints: 54 }, ranked)).toBe(18);
    expect(soloLpChange({ rankTier: "Emerald", rankDivision: "III", leaguePoints: 90 }, ranked)).toBe(82);
    expect(soloLpChange({ rankTier: "Unranked", leaguePoints: 0 }, ranked)).toBeNull();
    expect(soloLpChange({ rankTier: "Gold", leaguePoints: 0 }, null)).toBeNull();
  });
});

describe("vault matching", () => {
  const accounts = [
    { id: "a", summonerName: "Me#EUW", region: "EUW", puuid: "me" },
    { id: "b", summonerName: "Old Name", region: "EUW" },
    { id: "c", summonerName: "Other#NA1", region: "NA", puuid: "other" },
  ] as unknown as Account[];

  it("matches by puuid first, then by Riot ID or bare name", () => {
    expect(findVaultAccount(accounts, { puuid: "me", name: "Renamed#EUW" })?.id).toBe("a");
    expect(findVaultAccount(accounts, { name: "me#euw" })?.id).toBe("a");
    expect(findVaultAccount(accounts, { name: "Old Name" })?.id).toBe("b");
    expect(findVaultAccount(accounts, { name: "Me" })?.id).toBe("a");
    expect(findVaultAccount(accounts, { name: "Nobody#X" })).toBeUndefined();
  });

  it("matches the client's own PUUID, which is not the Riot API's", () => {
    // The client answers with a 36-char UUID, the Riot API with a 78-char id: same account, two spaces.
    const vault = [
      { id: "a", summonerName: "Pinocchio#EUWW", region: "EUW", puuid: "dVBw-riot-78-char-id", lcuPuuid: "b7fe-client-uuid" },
    ] as unknown as Account[];
    expect(findVaultAccount(vault, { puuid: "b7fe-client-uuid" })?.id).toBe("a");
    expect(findVaultAccount(vault, { puuid: "dVBw-riot-78-char-id" })?.id).toBe("a");
  });

  it("falls back to the Riot ID when the two PUUID spaces disagree", () => {
    // Regression: a mismatching PUUID used to be treated as proof the account was not in the vault
    expect(findVaultAccount(accounts, { puuid: "a-client-uuid-we-never-saw", name: "Me#EUW" })?.id).toBe("a");
  });

  it("only uses the client for accounts on the client's region", () => {
    expect(canUseLcuFor(accounts[0], "EUW")).toBe(true);
    expect(canUseLcuFor(accounts[2], "EUW")).toBe(false);
    expect(canUseLcuFor(accounts[0], null)).toBe(false);
  });

  it("matches lobby members, using custom teams when present", () => {
    const member = (over: Partial<LcuLobby["members"][number]>) => ({ puuid: "", summonerId: 0, name: "", iconId: 0, level: 0, teamId: 0, isLeader: false, isSpectator: false, isBot: false, botChampionId: 0, botDifficulty: "", ready: true, positions: [], isLocal: false, ...over });
    const lobby: LcuLobby = {
      partyId: "p",
      queueId: 0,
      gameMode: "CLASSIC",
      mapId: 11,
      pickType: "",
      isCustom: true,
      customName: "Scrim",
      maxTeamSize: 5,
      maxLobbySize: 10,
      canStart: true,
      isLeader: true,
      members: [member({ puuid: "me", name: "Me#EUW" })],
      team100: [member({ puuid: "me", name: "Me#EUW", teamId: 100 })],
      team200: [member({ puuid: "other", name: "Other#NA1", teamId: 200 }), member({ isBot: true, name: "Bot", teamId: 200 })],
      spectators: [],
      invitations: [],
    };
    const matches = matchLobbyMembers(lobby, accounts);
    expect(matches.map((m) => m.account?.id)).toEqual(["a", "c", undefined]);
    expect(matchLobbyMembers(null, accounts)).toEqual([]);
  });
});

describe("describeGameEnd", () => {
  it("summarises the result for a toast", () => {
    const summary = endOfGameToSummaries(gameEnded, new Set(["me"]), championMap)[0];
    expect(describeGameEnd(summary, null)).toEqual({ title: "Victory as Ahri · 10/2/8", description: "Custom · 30 min" });
    expect(describeGameEnd({ ...summary, ranked: true, queueLabel: "Ranked solo" }, 18).description).toBe("Ranked solo · 30 min · +18 LP");
  });
});
