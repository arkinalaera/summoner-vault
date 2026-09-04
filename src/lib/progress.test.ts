import { describe, expect, it } from "vitest";
import type { Account, RankDivision, RankSnapshot, RankTier } from "@/types/account";
import type { MatchSummary } from "@/types/stats";
import {
  attributeLp,
  climbProjection,
  describeRankChange,
  lpEconomics,
  milestoneDetail,
  milestones,
  milestoneTitle,
  rankChange,
  startOfToday,
  todayProgress,
  vaultToday,
  type LpAttribution,
} from "./progress";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const T0 = new Date("2026-09-03T18:00:00Z").getTime();

function snap(t: number, tier: RankTier, division: RankDivision | undefined, lp: number, wins: number, losses: number): RankSnapshot {
  return { t: new Date(t).toISOString(), tier, division, lp, wins, losses };
}

let seq = 0;
function match(overrides: Partial<MatchSummary> & { endedAt: number }): MatchSummary {
  seq++;
  const duration = 1800;
  return {
    matchId: `EUW1_${1000 + seq}`,
    puuid: "p",
    queueId: 420,
    queueLabel: "Ranked solo",
    gameMode: "CLASSIC",
    ranked: true,
    championId: 103,
    champion: "Ahri",
    championKey: "Ahri",
    role: "MIDDLE",
    win: true,
    remake: false,
    kills: 5,
    deaths: 3,
    assists: 7,
    cs: 180,
    csPerMin: 6,
    gold: 11000,
    damage: 18000,
    damageTaken: 15000,
    visionScore: 20,
    killParticipation: 0.6,
    damageShare: 0.25,
    largestMultiKill: 1,
    pentaKills: 0,
    quadraKills: 0,
    tripleKills: 0,
    firstBlood: false,
    duration,
    createdAt: overrides.endedAt - duration * 1000,
    teammates: [],
    ...overrides,
  };
}

function account(overrides: Partial<Account>): Account {
  return {
    id: overrides.id ?? Math.random().toString(36).slice(2),
    accountName: "",
    summonerName: "Nasus Enjoyer#EUW",
    region: "EUW",
    rankTier: "Gold",
    rankDivision: "II",
    gamesCount: 20,
    login: "l",
    password: "p",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

// ---------------------------------------------------------------- attributeLp

describe("attributeLp", () => {
  it("attributes the LP moved between two snapshots to the single game that separates them", () => {
    const history = [snap(T0, "Gold", "II", 40, 10, 10), snap(T0 + 20 * MIN, "Gold", "II", 62, 11, 10)];
    const game = match({ endedAt: T0 + 10 * MIN, win: true });
    const out = attributeLp(history, [game], "solo");
    const a = out.get(game.matchId);
    expect(a).toBeDefined();
    expect(a!.lp).toBe(22);
    expect(a!.group).toBeNull();
    expect(a!.change).toBeNull();
    expect(a!.queue).toBe("solo");
    expect(a!.before.lp).toBe(40);
    expect(a!.after.lp).toBe(62);
  });

  it("marks a loss with the negative movement", () => {
    const history = [snap(T0, "Gold", "II", 40, 10, 10), snap(T0 + 20 * MIN, "Gold", "II", 23, 10, 11)];
    const game = match({ endedAt: T0 + 10 * MIN, win: false });
    expect(attributeLp(history, [game], "solo").get(game.matchId)!.lp).toBe(-17);
  });

  it("leaves games observed by one sync as a group total instead of inventing a split", () => {
    const history = [snap(T0, "Gold", "II", 40, 10, 10), snap(T0 + 90 * MIN, "Gold", "II", 78, 12, 10)];
    const g1 = match({ endedAt: T0 + 30 * MIN, win: true });
    const g2 = match({ endedAt: T0 + 70 * MIN, win: true });
    const out = attributeLp(history, [g1, g2], "solo");
    for (const g of [g1, g2]) {
      const a = out.get(g.matchId)!;
      expect(a.lp).toBeNull();
      expect(a.group).toEqual({ total: 38, games: 2 });
    }
  });

  it("reports the group size the snapshots saw even when the cache lacks a game", () => {
    const history = [snap(T0, "Gold", "II", 40, 10, 10), snap(T0 + 90 * MIN, "Gold", "II", 78, 12, 10)];
    const g1 = match({ endedAt: T0 + 70 * MIN, win: true });
    const a = attributeLp(history, [g1], "solo").get(g1.matchId)!;
    expect(a.group).toEqual({ total: 38, games: 2 });
  });

  it("attributes nothing when the game result contradicts the counters", () => {
    const history = [snap(T0, "Gold", "II", 40, 10, 10), snap(T0 + 20 * MIN, "Gold", "II", 62, 11, 10)];
    const game = match({ endedAt: T0 + 10 * MIN, win: false });
    expect(attributeLp(history, [game], "solo").size).toBe(0);
  });

  it("ignores remakes", () => {
    const history = [snap(T0, "Gold", "II", 40, 10, 10), snap(T0 + 40 * MIN, "Gold", "II", 62, 11, 10)];
    const remake = match({ endedAt: T0 + 10 * MIN, win: false, remake: true, duration: 200 });
    const game = match({ endedAt: T0 + 30 * MIN, win: true });
    const out = attributeLp(history, [remake, game], "solo");
    expect(out.has(remake.matchId)).toBe(false);
    expect(out.get(game.matchId)!.lp).toBe(22);
  });

  it("only considers the requested queue", () => {
    const history = [snap(T0, "Gold", "II", 40, 10, 10), snap(T0 + 20 * MIN, "Gold", "II", 62, 11, 10)];
    const flex = match({ endedAt: T0 + 10 * MIN, win: true, queueId: 440, queueLabel: "Ranked flex" });
    expect(attributeLp(history, [flex], "solo").size).toBe(0);
    expect(attributeLp(history, [flex], "flex").get(flex.matchId)!.queue).toBe("flex");
  });

  it("accepts a game that ended just before the earlier snapshot, which the API had not indexed yet", () => {
    const history = [snap(T0, "Gold", "II", 40, 10, 10), snap(T0 + 10 * MIN, "Gold", "II", 62, 11, 10)];
    const game = match({ endedAt: T0 - 2 * MIN, win: true });
    expect(attributeLp(history, [game], "solo").get(game.matchId)!.lp).toBe(22);
  });

  it("does not use a game that ended long before the earlier snapshot", () => {
    const history = [snap(T0, "Gold", "II", 40, 10, 10), snap(T0 + 10 * MIN, "Gold", "II", 62, 11, 10)];
    const game = match({ endedAt: T0 - 30 * MIN, win: true });
    expect(attributeLp(history, [game], "solo").size).toBe(0);
  });

  // The interval is (earlier snapshot − 5 min API lag, later snapshot + 2 min clock slack];
  // both ends are pinned so a game sitting exactly on one lands in a single interval.
  it("excludes a game ending exactly at the start of the window and takes the next millisecond", () => {
    const history = [snap(T0, "Gold", "II", 40, 10, 10), snap(T0 + 10 * MIN, "Gold", "II", 62, 11, 10)];
    expect(attributeLp(history, [match({ endedAt: T0 - 5 * MIN, win: true })], "solo").size).toBe(0);
    expect(attributeLp(history, [match({ endedAt: T0 - 5 * MIN + 1, win: true })], "solo").size).toBe(1);
  });

  it("includes a game ending exactly at the end of the window and drops the next millisecond", () => {
    const history = [snap(T0, "Gold", "II", 40, 10, 10), snap(T0 + 10 * MIN, "Gold", "II", 62, 11, 10)];
    expect(attributeLp(history, [match({ endedAt: T0 + 12 * MIN, win: true })], "solo").size).toBe(1);
    expect(attributeLp(history, [match({ endedAt: T0 + 12 * MIN + 1, win: true })], "solo").size).toBe(0);
  });

  it("prefers the game closest to the later snapshot", () => {
    const history = [snap(T0, "Gold", "II", 40, 10, 10), snap(T0 + 20 * MIN, "Gold", "II", 62, 11, 10)];
    const older = match({ endedAt: T0 - 4 * MIN, win: true });
    const newer = match({ endedAt: T0 + 10 * MIN, win: true });
    const out = attributeLp(history, [older, newer], "solo");
    expect(out.get(newer.matchId)!.lp).toBe(22);
    expect(out.has(older.matchId)).toBe(false);
  });

  it("never attributes a game twice across consecutive pairs", () => {
    const history = [snap(T0, "Gold", "II", 40, 10, 10), snap(T0 + 20 * MIN, "Gold", "II", 62, 11, 10), snap(T0 + 40 * MIN, "Gold", "II", 84, 12, 10)];
    const g1 = match({ endedAt: T0 + 10 * MIN, win: true });
    const g2 = match({ endedAt: T0 + 30 * MIN, win: true });
    const out = attributeLp(history, [g1, g2], "solo");
    expect(out.get(g1.matchId)!.lp).toBe(22);
    expect(out.get(g2.matchId)!.lp).toBe(22);
    expect(out.get(g2.matchId)!.before.lp).toBe(62);
  });

  it("crosses a division and flags the promotion", () => {
    const history = [snap(T0, "Gold", "II", 85, 10, 10), snap(T0 + 20 * MIN, "Gold", "I", 5, 11, 10)];
    const game = match({ endedAt: T0 + 10 * MIN, win: true });
    const a = attributeLp(history, [game], "solo").get(game.matchId)!;
    expect(a.lp).toBe(20);
    expect(a.change).toBe("promoted");
  });

  it("flags a demotion", () => {
    const history = [snap(T0, "Gold", "I", 0, 10, 10), snap(T0 + 20 * MIN, "Gold", "II", 75, 10, 11)];
    const game = match({ endedAt: T0 + 10 * MIN, win: false });
    const a = attributeLp(history, [game], "solo").get(game.matchId)!;
    expect(a.lp).toBe(-25);
    expect(a.change).toBe("demoted");
  });

  it("attributes nothing to a pair whose counters did not move (decay)", () => {
    const history = [snap(T0, "Diamond", "IV", 50, 10, 10), snap(T0 + DAY, "Diamond", "IV", 25, 10, 10)];
    const game = match({ endedAt: T0 + 12 * HOUR, win: true });
    expect(attributeLp(history, [game], "solo").size).toBe(0);
  });

  it("skips unranked snapshots and copes with an empty history", () => {
    const history = [snap(T0, "Unranked", undefined, 0, 0, 0), snap(T0 + 20 * MIN, "Gold", "II", 62, 11, 10)];
    const game = match({ endedAt: T0 + 10 * MIN, win: true });
    expect(attributeLp(history, [game], "solo").size).toBe(0);
    expect(attributeLp(undefined, [game], "solo").size).toBe(0);
    expect(attributeLp([], [], "solo").size).toBe(0);
  });
});

// ---------------------------------------------------------------- milestones

describe("milestones", () => {
  it("reports a promotion with the LP moved and the games it took", () => {
    const history = [snap(T0, "Gold", "II", 85, 10, 10), snap(T0 + 20 * MIN, "Gold", "I", 5, 11, 10)];
    const out = milestones(history, "solo");
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ kind: "promoted", queue: "solo", lp: 20, games: 1 });
    expect(out[0].from.division).toBe("II");
    expect(out[0].to.division).toBe("I");
    expect(out[0].t).toBe(history[1].t);
  });

  it("reports a demotion after a loss", () => {
    const history = [snap(T0, "Gold", "I", 0, 10, 10), snap(T0 + 20 * MIN, "Gold", "II", 75, 10, 11)];
    expect(milestones(history, "solo")[0]).toMatchObject({ kind: "demoted", lp: -25, games: 1 });
  });

  it("reports LP lost without a game as decay", () => {
    const history = [snap(T0, "Diamond", "IV", 50, 10, 10), snap(T0 + DAY, "Diamond", "IV", 25, 10, 10)];
    expect(milestones(history, "solo")[0]).toMatchObject({ kind: "decay", lp: -25, games: 0 });
  });

  it("classifies a demotion without a game as decay", () => {
    const history = [snap(T0, "Diamond", "IV", 0, 10, 10), snap(T0 + DAY, "Emerald", "I", 75, 10, 10)];
    const out = milestones(history, "solo");
    expect(out).toHaveLength(1);
    expect(out[0].kind).toBe("decay");
    expect(out[0].to.tier).toBe("Emerald");
  });

  it("ignores ordinary LP moves and upward corrections without games", () => {
    const history = [snap(T0, "Gold", "II", 40, 10, 10), snap(T0 + HOUR, "Gold", "II", 62, 11, 10), snap(T0 + 2 * HOUR, "Gold", "II", 70, 11, 10)];
    expect(milestones(history, "solo")).toEqual([]);
  });

  it("keeps milestones chronological and returns nothing for short histories", () => {
    const history = [
      snap(T0, "Gold", "II", 85, 10, 10),
      snap(T0 + HOUR, "Gold", "I", 5, 11, 10),
      snap(T0 + 2 * HOUR, "Gold", "I", 0, 11, 11),
      snap(T0 + 3 * HOUR, "Gold", "II", 75, 11, 12),
    ];
    const out = milestones(history, "solo");
    expect(out.map((m) => m.kind)).toEqual(["promoted", "demoted"]);
    expect(milestones([history[0]], "solo")).toEqual([]);
    expect(milestones(undefined, "solo")).toEqual([]);
  });
});

describe("milestone labels", () => {
  it("names promotions, demotions and decay", () => {
    const promoted = milestones([snap(T0, "Gold", "II", 85, 10, 10), snap(T0 + HOUR, "Gold", "I", 5, 11, 10)], "solo")[0];
    expect(milestoneTitle(promoted)).toBe("Promoted to Gold I");
    expect(milestoneDetail(promoted)).toBe("from Gold II · +20 LP · 1 game");
    const demoted = milestones([snap(T0, "Gold", "I", 0, 10, 10), snap(T0 + HOUR, "Gold", "II", 75, 10, 11)], "solo")[0];
    expect(milestoneTitle(demoted)).toBe("Demoted to Gold II");
    const decay = milestones([snap(T0, "Diamond", "IV", 50, 10, 10), snap(T0 + DAY, "Diamond", "IV", 25, 10, 10)], "solo")[0];
    expect(milestoneTitle(decay)).toBe("Decay · −25 LP");
    expect(milestoneDetail(decay)).toBe("Diamond IV · no game played");
    const decayDrop = milestones([snap(T0, "Diamond", "IV", 0, 10, 10), snap(T0 + DAY, "Emerald", "I", 75, 10, 10)], "solo")[0];
    expect(milestoneDetail(decayDrop)).toBe("Diamond IV → Emerald I · no game played");
  });
});

// ---------------------------------------------------------------- economics & projection

function attribution(lp: number | null, win: boolean, group: LpAttribution["group"] = null, groupKey = 0): LpAttribution {
  const before = snap(T0 + groupKey * HOUR, "Gold", "II", 50, 10, 10);
  return {
    matchId: `m${seq++}`,
    queue: "solo",
    lp,
    group,
    before,
    after: snap(T0 + groupKey * HOUR + 10 * MIN, "Gold", "II", 50 + (lp ?? 0), win ? 11 : 10, win ? 10 : 11),
    change: null,
    win,
  };
}

describe("lpEconomics", () => {
  it("averages exact wins and losses and nets the group totals once", () => {
    const group = { total: 30, games: 2 };
    const list = [attribution(20, true), attribution(24, true), attribution(-18, false), attribution(null, true, group, 5), attribution(null, true, group, 5)];
    const eco = lpEconomics(list);
    expect(eco.wins).toBe(2);
    expect(eco.losses).toBe(1);
    expect(eco.avgWin).toBe(22);
    expect(eco.avgLoss).toBe(18);
    expect(eco.net).toBe(56);
    expect(eco.games).toBe(5);
  });

  it("returns null averages when a side has no exact game", () => {
    const eco = lpEconomics([attribution(20, true)]);
    expect(eco.avgWin).toBe(20);
    expect(eco.avgLoss).toBeNull();
    expect(lpEconomics([]).games).toBe(0);
  });
});

describe("climbProjection", () => {
  const eco = { games: 10, wins: 5, losses: 5, avgWin: 22, avgLoss: 18, net: 20 };

  it("projects the games needed for the next division at the season winrate", () => {
    const p = climbProjection({ tier: "Gold", division: "II", lp: 54 }, eco, 55);
    expect(p.status).toBe("ok");
    if (p.status !== "ok") return;
    expect(p.target).toBe("Gold I");
    expect(p.lpNeeded).toBe(46);
    expect(p.winsInARow).toBe(3);
    // 0.55 × 22 − 0.45 × 18 = 4 LP per game
    expect(p.gamesAtWinrate).toBe(12);
  });

  it("names the next tier when the division is the last one", () => {
    const p = climbProjection({ tier: "Gold", division: "I", lp: 80 }, eco, 55);
    expect(p.status).toBe("ok");
    if (p.status === "ok") expect(p.target).toBe("Platinum IV");
    const master = climbProjection({ tier: "Diamond", division: "I", lp: 80 }, eco, 55);
    if (master.status === "ok") expect(master.target).toBe("Master");
  });

  it("has no target for apex tiers or unranked accounts", () => {
    expect(climbProjection({ tier: "Master", division: undefined, lp: 120 }, eco, 55).status).toBe("apex");
    expect(climbProjection({ tier: "Unranked", division: undefined, lp: 0 }, eco, 55).status).toBe("unranked");
  });

  it("needs three exact wins and three exact losses", () => {
    expect(climbProjection({ tier: "Gold", division: "II", lp: 54 }, { ...eco, wins: 2 }, 55).status).toBe("sample");
    expect(climbProjection({ tier: "Gold", division: "II", lp: 54 }, { ...eco, losses: 2, avgLoss: null }, 55).status).toBe("sample");
  });

  it("says so when the winrate does not climb", () => {
    expect(climbProjection({ tier: "Gold", division: "II", lp: 54 }, { ...eco, avgWin: 18, avgLoss: 22 }, 40).status).toBe("not-climbing");
  });
});

// ---------------------------------------------------------------- rank change between two syncs

describe("rankChange", () => {
  it("detects a solo promotion between two account states", () => {
    const before = account({ rankTier: "Emerald", rankDivision: "II", leaguePoints: 92 });
    const after = { ...before, rankTier: "Emerald" as const, rankDivision: "I" as const, leaguePoints: 12 };
    const changes = rankChange(before, after);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ queue: "solo", kind: "promoted" });
    expect(changes[0].from).toEqual({ tier: "Emerald", division: "II", lp: 92 });
    expect(changes[0].to).toEqual({ tier: "Emerald", division: "I", lp: 12 });
  });

  it("detects a flex demotion and ignores plain LP moves", () => {
    const before = account({ flexRankTier: "Platinum", flexRankDivision: "IV", flexLeaguePoints: 0, leaguePoints: 40 });
    const after = { ...before, flexRankTier: "Gold" as const, flexRankDivision: "I" as const, flexLeaguePoints: 75, leaguePoints: 60 };
    const changes = rankChange(before, after);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ queue: "flex", kind: "demoted" });
  });

  it("does not treat a first placement as a promotion", () => {
    const before = account({ rankTier: "Unranked", rankDivision: undefined });
    const after = { ...before, rankTier: "Gold" as const, rankDivision: "IV" as const, leaguePoints: 20 };
    expect(rankChange(before, after)).toEqual([]);
  });

  it("describes the change for a toast", () => {
    const before = account({ rankTier: "Emerald", rankDivision: "II", leaguePoints: 92 });
    const after = { ...before, rankTier: "Emerald" as const, rankDivision: "I" as const, leaguePoints: 12 };
    const text = describeRankChange(rankChange(before, after)[0], after);
    expect(text.title).toBe("Promoted to Emerald I");
    expect(text.description).toContain("Nasus Enjoyer#EUW");
    expect(text.description).toContain("Solo/Duo");
    expect(text.description).toContain("Emerald II");
  });
});

// ---------------------------------------------------------------- today

describe("today", () => {
  const now = new Date(2026, 8, 4, 15, 0, 0).getTime(); // local time
  const midnight = new Date(2026, 8, 4, 0, 0, 0).getTime();

  it("starts the day at local midnight", () => {
    expect(startOfToday(now)).toBe(midnight);
  });

  it("measures LP, games and results since the last snapshot before midnight", () => {
    const history = [snap(midnight - 2 * HOUR, "Gold", "II", 40, 10, 10), snap(midnight + 10 * HOUR, "Gold", "II", 62, 11, 10), snap(midnight + 14 * HOUR, "Gold", "II", 45, 11, 11)];
    const acc = account({ rankHistory: history });
    const today = todayProgress(acc, now);
    expect(today.solo).toMatchObject({ lp: 5, games: 2, wins: 1, losses: 1 });
    expect(today.flex).toBeNull();
  });

  it("reports nothing for an account without games today", () => {
    const history = [snap(midnight - 2 * HOUR, "Gold", "II", 40, 10, 10), snap(midnight - HOUR, "Gold", "II", 62, 11, 10)];
    expect(todayProgress(account({ rankHistory: history }), now).solo).toBeNull();
  });

  it("aggregates the vault and lists the accounts that played", () => {
    const played = account({ id: "a", rankHistory: [snap(midnight - HOUR, "Gold", "II", 40, 10, 10), snap(midnight + HOUR, "Gold", "II", 62, 11, 10)] });
    const flexOnly = account({ id: "b", flexRankHistory: [snap(midnight - HOUR, "Silver", "I", 40, 10, 10), snap(midnight + HOUR, "Silver", "I", 20, 10, 11)] });
    const idle = account({ id: "c", rankHistory: [snap(midnight - HOUR, "Gold", "II", 40, 10, 10)] });
    const day = vaultToday([played, flexOnly, idle], now);
    expect(day.lp).toBe(2);
    expect(day.games).toBe(2);
    expect(day.wins).toBe(1);
    expect(day.losses).toBe(1);
    expect(day.played.map((p) => p.account.id)).toEqual(["a", "b"]);
    expect(day.played[1].flex?.lp).toBe(-20);
  });
});
