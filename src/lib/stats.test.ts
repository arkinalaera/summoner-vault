import { describe, expect, it } from "vitest";
import type { MatchSummary } from "@/types/stats";
import {
  championBreakdown,
  currentStreak,
  frequentTeammates,
  isMvp,
  longestWinStreak,
  performanceScore,
  recentForm,
  records,
  roleBreakdown,
  scopeMatches,
  summarize,
} from "./stats";

let counter = 0;

function match(overrides: Partial<MatchSummary> = {}): MatchSummary {
  counter++;
  return {
    matchId: `EUW1_${counter}`,
    puuid: "me",
    queueId: 420,
    queueLabel: "Ranked Solo",
    gameMode: "CLASSIC",
    ranked: true,
    championId: 1,
    champion: "Annie",
    championKey: "Annie",
    role: "MIDDLE",
    win: true,
    remake: false,
    kills: 5,
    deaths: 2,
    assists: 7,
    cs: 200,
    csPerMin: 7,
    gold: 12000,
    damage: 20000,
    damageTaken: 15000,
    visionScore: 20,
    killParticipation: 0.6,
    damageShare: 0.25,
    largestMultiKill: 1,
    pentaKills: 0,
    quadraKills: 0,
    tripleKills: 0,
    firstBlood: false,
    duration: 1800,
    createdAt: 1_000_000 + counter * 10_000,
    endedAt: 1_000_000 + counter * 10_000 + 1800_000,
    teammates: [],
    ...overrides,
  };
}

describe("summarize", () => {
  it("returns empty stats for no matches", () => {
    const s = summarize([]);
    expect(s.games).toBe(0);
    expect(s.winrate).toBeNull();
  });

  it("computes winrate, averages and KDA, excluding remakes", () => {
    const s = summarize([
      match({ win: true, kills: 10, deaths: 2, assists: 4 }),
      match({ win: false, kills: 2, deaths: 6, assists: 8 }),
      match({ remake: true, win: false, kills: 0, deaths: 0, assists: 0 }),
    ]);
    expect(s.games).toBe(2);
    expect(s.winrate).toBe(50);
    expect(s.avgKills).toBe(6);
    expect(s.kda).toBeCloseTo((12 + 12) / 8);
  });

  it("treats zero deaths as a perfect KDA", () => {
    expect(summarize([match({ kills: 3, deaths: 0, assists: 4 })]).kda).toBe(7);
  });
});

describe("streaks & form", () => {
  it("detects the current streak from the newest match", () => {
    const list = [match({ win: false, createdAt: 1 }), match({ win: true, createdAt: 2 }), match({ win: true, createdAt: 3 })];
    expect(currentStreak(list)).toEqual({ kind: "win", length: 2 });
    expect(currentStreak([])).toEqual({ kind: "none", length: 0 });
  });

  it("finds the longest win streak", () => {
    const list = [
      match({ win: true, createdAt: 1 }),
      match({ win: true, createdAt: 2 }),
      match({ win: true, createdAt: 3 }),
      match({ win: false, createdAt: 4 }),
      match({ win: true, createdAt: 5 }),
    ];
    expect(longestWinStreak(list)).toBe(3);
  });

  it("returns recent form newest first", () => {
    const list = [match({ win: false, createdAt: 1 }), match({ win: true, createdAt: 2 })];
    expect(recentForm(list)).toEqual([true, false]);
  });
});

describe("breakdowns", () => {
  it("groups by champion, sorted by games then winrate", () => {
    const list = [
      match({ championId: 1, champion: "Annie", win: true }),
      match({ championId: 1, champion: "Annie", win: false }),
      match({ championId: 2, champion: "Ahri", win: true }),
      match({ championId: 3, champion: "Zed", win: true }),
      match({ championId: 3, champion: "Zed", win: true }),
    ];
    const rows = championBreakdown(list);
    expect(rows.map((r) => r.champion)).toEqual(["Zed", "Annie", "Ahri"]);
    expect(rows[0].winrate).toBe(100);
    expect(rows[1].games).toBe(2);
  });

  it("groups by role, ignoring unknown roles", () => {
    const list = [match({ role: "TOP" }), match({ role: "TOP", win: false }), match({ role: "UNKNOWN" }), match({ role: "JUNGLE" })];
    const rows = roleBreakdown(list);
    expect(rows[0]).toMatchObject({ role: "TOP", games: 2, winrate: 50 });
    expect(rows[1].role).toBe("JUNGLE");
    expect(rows.some((r) => r.role === "UNKNOWN")).toBe(false);
    expect(rows[0].share).toBeCloseTo(2 / 3);
  });
});

describe("performance score", () => {
  it("is deterministic and bounded", () => {
    const m = match();
    expect(performanceScore(m)).toBe(performanceScore(m));
    expect(performanceScore(m)).toBeGreaterThan(0);
    expect(performanceScore(m)).toBeLessThanOrEqual(10);
  });

  it("marks dominant games as MVP and feeding games as not", () => {
    const dominant = match({ kills: 14, deaths: 1, assists: 10, killParticipation: 0.8, damageShare: 0.35, csPerMin: 9, win: true });
    const feeding = match({ kills: 1, deaths: 9, assists: 2, killParticipation: 0.2, damageShare: 0.1, csPerMin: 4, win: false });
    expect(isMvp(dominant)).toBe(true);
    expect(isMvp(feeding)).toBe(false);
    expect(performanceScore(dominant)).toBeGreaterThan(performanceScore(feeding));
  });

  it("uses vision instead of farming for supports", () => {
    const support = match({ role: "UTILITY", csPerMin: 1, visionScore: 70, duration: 1800 });
    const supportNoVision = match({ role: "UTILITY", csPerMin: 1, visionScore: 5, duration: 1800 });
    expect(performanceScore(support)).toBeGreaterThan(performanceScore(supportNoVision));
  });
});

describe("records & teammates", () => {
  it("returns no records without matches", () => {
    expect(records([])).toEqual([]);
  });

  it("finds the standout games", () => {
    const list = [
      match({ kills: 3, deaths: 3, assists: 3, damage: 10000, largestMultiKill: 1 }),
      match({ kills: 15, deaths: 0, assists: 2, damage: 40000, largestMultiKill: 4 }),
    ];
    const r = records(list);
    const byLabel = Object.fromEntries(r.map((e) => [e.label, e]));
    expect(byLabel["Best KDA"].value).toBe("Perfect");
    expect(byLabel["Most kills"].value).toBe("15");
    expect(byLabel["Most damage"].value).toBe("40,000");
    expect(byLabel["Biggest multi-kill"].value).toBe("Quadra kill");
  });

  it("counts frequent teammates with their winrate", () => {
    const list = [
      match({ win: true, teammates: [{ name: "Duo#EUW", championId: 1, champion: "Annie" }] }),
      match({ win: false, teammates: [{ name: "Duo#EUW", championId: 2, champion: "Ahri" }] }),
      match({ win: true, teammates: [{ name: "Random#EUW", championId: 3, champion: "Zed" }] }),
    ];
    const duos = frequentTeammates(list, 2);
    expect(duos).toEqual([{ name: "Duo#EUW", games: 2, wins: 1, winrate: 50 }]);
  });

  it("scopes to ranked queues", () => {
    const list = [match({ ranked: true }), match({ ranked: false, queueId: 450 })];
    expect(scopeMatches(list, "ranked")).toHaveLength(1);
    expect(scopeMatches(list, "all")).toHaveLength(2);
  });
});
