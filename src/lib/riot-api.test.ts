import { afterEach, describe, expect, it, vi } from "vitest";
import { describeRiotError, missingApiKeyError, normalizeDivision, normalizeTier, queueLabel, RiotApiError, summarizeMatch, toRiotError, validateApiKey } from "./riot-api";

describe("error mapping", () => {
  it("explains an expired key and points to Settings", () => {
    const desc = describeRiotError(new RiotApiError("invalid-key", "Riot API key expired or invalid. Update it in Settings.", 403));
    expect(desc.title).toBe("API key rejected");
    expect(desc.actionable).toBe(true);
  });

  it("asks for a key when the app has none, and sends the player to Settings", () => {
    const desc = describeRiotError(missingApiKeyError());
    expect(desc.kind).toBe("missing-key");
    expect(desc.title).toBe("Riot API key needed");
    expect(desc.actionable).toBe(true);
  });

  it("treats fetch failures as network errors", () => {
    const err = toRiotError(new TypeError("Failed to fetch"));
    expect(err.kind).toBe("network");
    expect(describeRiotError(err).title).toBe("No connection");
  });

  it("wraps unknown errors", () => {
    expect(toRiotError(new Error("boom")).kind).toBe("unknown");
    expect(toRiotError("weird").message).toBe("Unknown Riot API error.");
  });
});

describe("normalizers", () => {
  it("maps tiers case-insensitively", () => {
    expect(normalizeTier("EMERALD")).toBe("Emerald");
    expect(normalizeTier("emerald")).toBe("Emerald");
    expect(normalizeTier(undefined)).toBe("Unranked");
    expect(normalizeTier("WOOD")).toBe("Unranked");
  });

  it("validates divisions", () => {
    expect(normalizeDivision("II")).toBe("II");
    expect(normalizeDivision("V")).toBeUndefined();
  });

  it("labels queues", () => {
    expect(queueLabel(420)).toBe("Ranked solo");
    expect(queueLabel(450)).toBe("ARAM");
    expect(queueLabel(9999, "CHERRY")).toBe("Cherry");
  });
});

describe("summarizeMatch", () => {
  const championMap = { 103: { name: "Ahri", id: "Ahri" }, 64: { name: "Lee Sin", id: "LeeSin" } };

  function participant(overrides: Record<string, unknown>) {
    return {
      puuid: "other",
      teamId: 100,
      championId: 64,
      championName: "LeeSin",
      teamPosition: "JUNGLE",
      kills: 2,
      deaths: 3,
      assists: 4,
      totalMinionsKilled: 50,
      neutralMinionsKilled: 100,
      goldEarned: 9000,
      totalDamageDealtToChampions: 10000,
      totalDamageTaken: 15000,
      visionScore: 20,
      largestMultiKill: 1,
      win: true,
      riotIdGameName: "Mate",
      riotIdTagline: "EUW",
      ...overrides,
    };
  }

  const match = {
    metadata: { matchId: "EUW1_1" },
    info: {
      queueId: 420,
      gameMode: "CLASSIC",
      gameDuration: 1800,
      gameCreation: 1_700_000_000_000,
      gameEndTimestamp: 1_700_000_000_000 + 1_800_000,
      participants: [
        participant({ puuid: "me", championId: 103, championName: "Ahri", teamPosition: "MIDDLE", kills: 8, deaths: 2, assists: 6, totalDamageDealtToChampions: 30000, totalMinionsKilled: 180, neutralMinionsKilled: 0 }),
        participant({ puuid: "a" }),
        participant({ puuid: "b" }),
        participant({ puuid: "c" }),
        participant({ puuid: "d" }),
        participant({ puuid: "e", teamId: 200, win: false }),
      ],
    },
  };

  it("summarizes the tracked player's point of view", () => {
    const s = summarizeMatch(match, "me", championMap)!;
    expect(s.matchId).toBe("EUW1_1");
    expect(s.champion).toBe("Ahri");
    expect(s.championKey).toBe("Ahri");
    expect(s.role).toBe("MIDDLE");
    expect(s.ranked).toBe(true);
    expect(s.queueLabel).toBe("Ranked solo");
    expect(s.win).toBe(true);
    expect(s.cs).toBe(180);
    expect(s.csPerMin).toBe(6);
    expect(s.duration).toBe(1800);
    expect(s.teammates).toHaveLength(4);
    expect(s.teammates[0]).toEqual({ name: "Mate#EUW", championId: 64, champion: "Lee Sin" });
  });

  it("derives kill participation and damage share from the team", () => {
    const s = summarizeMatch(match, "me", championMap)!;
    // team kills: 8 + 4*2 = 16, my k+a = 14
    expect(s.killParticipation).toBeCloseTo(14 / 16);
    // team damage: 30000 + 4*10000 = 70000
    expect(s.damageShare).toBeCloseTo(30000 / 70000);
  });

  it("prefers Riot's challenge values when present", () => {
    const withChallenges = {
      ...match,
      info: {
        ...match.info,
        participants: match.info.participants.map((p) => (p.puuid === "me" ? { ...p, challenges: { killParticipation: 0.5, teamDamagePercentage: 0.2 } } : p)),
      },
    };
    const s = summarizeMatch(withChallenges, "me", championMap)!;
    expect(s.killParticipation).toBe(0.5);
    expect(s.damageShare).toBe(0.2);
  });

  it("flags remakes and handles legacy millisecond durations", () => {
    const remake = { ...match, info: { ...match.info, gameDuration: 180_000, gameEndTimestamp: undefined } };
    const s = summarizeMatch(remake, "me", championMap)!;
    expect(s.duration).toBe(180);
    expect(s.remake).toBe(true);
  });

  it("returns null when the player is not in the match", () => {
    expect(summarizeMatch(match, "ghost", championMap)).toBeNull();
  });
});

describe("validateApiKey", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("refuses a blank key without asking Riot", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(validateApiKey("   ")).rejects.toMatchObject({ kind: "missing-key" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("accepts a key Riot answers to, sending it as X-Riot-Token", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", fetchMock);
    await expect(validateApiKey("  RGAPI-good  ")).resolves.toBeUndefined();
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers["X-Riot-Token"]).toBe("RGAPI-good");
  });

  it("rejects a key Riot refuses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 403 }));
    await expect(validateApiKey("RGAPI-expired")).rejects.toMatchObject({ kind: "invalid-key" });
  });

  it("reports an unreachable Riot API as a network error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(validateApiKey("RGAPI-whatever")).rejects.toMatchObject({ kind: "network" });
  });
});
