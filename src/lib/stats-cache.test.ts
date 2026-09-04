import { beforeEach, describe, expect, it } from "vitest";
import type { MatchSummary } from "@/types/stats";
import { clearAllStatsCaches, matchCache, statsCache } from "./stats-cache";

function summary(matchId: string, puuid: string, overrides: Partial<MatchSummary> = {}): MatchSummary {
  return {
    matchId,
    puuid,
    queueId: 0,
    queueLabel: "Custom",
    gameMode: "CLASSIC",
    ranked: false,
    championId: 103,
    champion: "Ahri",
    championKey: "Ahri",
    role: "MIDDLE",
    win: true,
    remake: false,
    kills: 1,
    deaths: 1,
    assists: 1,
    cs: 100,
    csPerMin: 5,
    gold: 10000,
    damage: 10000,
    damageTaken: 10000,
    visionScore: 10,
    killParticipation: 0.5,
    damageShare: 0.2,
    largestMultiKill: 1,
    pentaKills: 0,
    quadraKills: 0,
    tripleKills: 0,
    firstBlood: false,
    duration: 1500,
    createdAt: 1000,
    endedAt: 1000 + 1500 * 1000,
    teammates: [],
    ...overrides,
  };
}

describe("match cache", () => {
  beforeEach(() => clearAllStatsCaches());

  it("keeps one entry per (match, player) so accounts in the same game do not overwrite each other", () => {
    matchCache.set(summary("EUW1_1", "me", { champion: "Ahri" }));
    matchCache.set(summary("EUW1_1", "friend", { champion: "Zed", win: false }));
    expect(matchCache.get("EUW1_1", "me")?.champion).toBe("Ahri");
    expect(matchCache.get("EUW1_1", "friend")?.champion).toBe("Zed");
    expect(matchCache.has("EUW1_1", "nobody")).toBe(false);
    expect(matchCache.size()).toBe(2);
  });

  it("rebuilds per-account stats from the player's own summaries, newest first", () => {
    statsCache.set({ puuid: "me", fetchedAt: 10, matches: [summary("EUW1_1", "me", { createdAt: 1 }), summary("EUW1_2", "me", { createdAt: 2 })], mastery: [] });
    statsCache.set({ puuid: "friend", fetchedAt: 10, matches: [summary("EUW1_2", "friend", { champion: "Zed", createdAt: 2 })], mastery: [] });
    // A later partial update merges with what was known
    const merged = statsCache.set({ puuid: "me", fetchedAt: 20, matches: [summary("EUW1_3", "me", { createdAt: 3 })], mastery: [] });
    expect(merged.matches.map((m) => m.matchId)).toEqual(["EUW1_3", "EUW1_2", "EUW1_1"]);
    expect(statsCache.get("me")?.matches.map((m) => m.champion)).toEqual(["Ahri", "Ahri", "Ahri"]);
    expect(statsCache.get("friend")?.matches.map((m) => m.champion)).toEqual(["Zed"]);
    expect(statsCache.get("nobody")).toBeUndefined();
  });
});
