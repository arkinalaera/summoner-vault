import { describe, expect, it } from "vitest";
import { applyPickBanPatch, describeAutopilot, normalizePickBan, replaceFirst } from "./automation";

describe("normalizePickBan", () => {
  it("migrates the first version's single pick and ban", () => {
    const out = normalizePickBan({ enabled: true, pickChampionId: 103, banChampionId: 238 });
    expect(out.picks.DEFAULT).toEqual([103]);
    expect(out.bans).toEqual([238]);
    expect(out.pickChampionId).toBe(103);
    expect(out.banChampionId).toBe(238);
  });

  it("keeps the lists and mirrors their first entries", () => {
    const out = normalizePickBan({ enabled: false, picks: { MIDDLE: [157, 157, 103], DEFAULT: [0, 238] } as never, bans: [64] });
    expect(out.picks.MIDDLE).toEqual([157, 103]);
    expect(out.picks.DEFAULT).toEqual([238]);
    expect(out.picks.TOP).toEqual([]);
    expect(out.pickChampionId).toBe(238);
    expect(out.banChampionId).toBe(64);
    expect(normalizePickBan(null).enabled).toBe(false);
  });
});

describe("replaceFirst", () => {
  it("edits the first slot and keeps the fallbacks", () => {
    expect(replaceFirst([103, 134, 157], 238)).toEqual([238, 134, 157]);
    expect(replaceFirst([103, 134, 157], 157)).toEqual([157, 134]);
    expect(replaceFirst([], 103)).toEqual([103]);
    expect(replaceFirst([103, 134], null)).toEqual([134]);
  });
});

describe("applyPickBanPatch", () => {
  const current = normalizePickBan({ enabled: true, picks: { DEFAULT: [103, 134], MIDDLE: [157] } as never, bans: [64, 11] });

  it("applies the quick pick and ban without touching the other lists", () => {
    const out = applyPickBanPatch(current, { pickChampionId: 238, banChampionId: null });
    expect(out.picks.DEFAULT).toEqual([238, 134]);
    expect(out.picks.MIDDLE).toEqual([157]);
    expect(out.bans).toEqual([11]);
    expect(out.enabled).toBe(true);
  });

  it("replaces a role list, the ban list and the switch", () => {
    const out = applyPickBanPatch(current, { picks: { TOP: [75, 86] }, bans: [350], enabled: false });
    expect(out.picks.TOP).toEqual([75, 86]);
    expect(out.picks.DEFAULT).toEqual([103, 134]);
    expect(out.bans).toEqual([350]);
    expect(out.enabled).toBe(false);
  });
});

describe("describeAutopilot", () => {
  const base = { active: true, stage: "queue" as const, gamesPlayed: 0, gamesTarget: 3, queueId: 420, message: "In queue.", nextActionAt: null, updatedAt: 0 };

  it("names the queue, the game in progress and the message", () => {
    expect(describeAutopilot(base, "Ranked Solo/Duo")).toBe("Autopilot · Ranked Solo/Duo · game 1 of 3 · In queue");
  });

  it("counts down to the next game after one ended", () => {
    const status = { ...base, stage: "post-game" as const, gamesPlayed: 1, nextActionAt: 10_000 };
    expect(describeAutopilot(status, "", 4_000)).toBe("Autopilot · game 1 of 3 · playing again in 6 s");
  });
});
