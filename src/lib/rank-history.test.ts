import { describe, expect, it } from "vitest";
import type { RankSnapshot } from "@/types/account";
import { appendSnapshot, lpDelta, MAX_HISTORY_ENTRIES, peakSnapshot } from "./rank-history";

const day = 24 * 60 * 60 * 1000;
const base = new Date("2026-08-20T10:00:00Z").getTime();

function snap(offsetDays: number, lp: number, wins = 10, losses = 10, tier: RankSnapshot["tier"] = "Gold"): RankSnapshot {
  return { t: new Date(base + offsetDays * day).toISOString(), tier, division: "II", lp, wins, losses };
}

describe("appendSnapshot", () => {
  it("adds the first snapshot", () => {
    expect(appendSnapshot(undefined, snap(0, 10))).toHaveLength(1);
  });

  it("skips a snapshot identical to the latest one", () => {
    const history = appendSnapshot([snap(0, 10)], snap(1, 10));
    expect(history).toHaveLength(1);
  });

  it("appends when LP, wins or losses change", () => {
    let history = appendSnapshot([snap(0, 10)], snap(1, 30, 11, 10));
    expect(history).toHaveLength(2);
    history = appendSnapshot(history, snap(2, 30, 11, 11));
    expect(history).toHaveLength(3);
  });

  it("ignores out-of-order observations", () => {
    const history = appendSnapshot([snap(2, 10)], snap(1, 50));
    expect(history).toHaveLength(1);
  });

  it("does not mutate the input", () => {
    const original = [snap(0, 10)];
    appendSnapshot(original, snap(1, 20));
    expect(original).toHaveLength(1);
  });

  it("caps the history length", () => {
    let history: RankSnapshot[] = [];
    for (let i = 0; i < MAX_HISTORY_ENTRIES + 20; i++) {
      history = appendSnapshot(history, snap(i / 24, i));
    }
    expect(history).toHaveLength(MAX_HISTORY_ENTRIES);
    expect(history[history.length - 1].lp).toBe(MAX_HISTORY_ENTRIES + 19);
  });
});

describe("lpDelta", () => {
  it("returns null with fewer than two snapshots", () => {
    expect(lpDelta([snap(0, 10)], 7 * day, base + 3 * day)).toBeNull();
  });

  it("uses the last snapshot before the window as baseline", () => {
    const history = [snap(0, 10, 10, 10), snap(3, 40, 12, 10), snap(6, 60, 13, 10)];
    const delta = lpDelta(history, 4 * day, base + 6 * day + 1000);
    expect(delta).not.toBeNull();
    expect(delta!.baseline.lp).toBe(10);
    expect(delta!.delta).toBe(50);
    expect(delta!.games).toBe(3);
    expect(delta!.coversWindow).toBe(true);
  });

  it("falls back to the earliest snapshot when tracking began inside the window", () => {
    const history = [snap(5, 10), snap(6, 35)];
    const delta = lpDelta(history, 7 * day, base + 6 * day + 1000);
    expect(delta!.delta).toBe(25);
    expect(delta!.coversWindow).toBe(false);
  });

  it("crosses divisions and tiers on the absolute scale", () => {
    const history: RankSnapshot[] = [
      { t: new Date(base).toISOString(), tier: "Gold", division: "I", lp: 80, wins: 1, losses: 1 },
      { t: new Date(base + day).toISOString(), tier: "Platinum", division: "IV", lp: 10, wins: 2, losses: 1 },
    ];
    expect(lpDelta(history, 7 * day, base + 2 * day)!.delta).toBe(30);
  });

  it("returns null when an endpoint is unranked", () => {
    const history: RankSnapshot[] = [
      { t: new Date(base).toISOString(), tier: "Unranked", lp: 0, wins: 0, losses: 0 },
      { t: new Date(base + day).toISOString(), tier: "Silver", division: "III", lp: 40, wins: 6, losses: 4 },
    ];
    expect(lpDelta(history, 7 * day, base + 2 * day)).toBeNull();
  });
});

describe("peakSnapshot", () => {
  it("finds the highest LP value", () => {
    const history = [snap(0, 10), snap(1, 90), snap(2, 40)];
    expect(peakSnapshot(history)!.lp).toBe(90);
  });

  it("returns null on empty history", () => {
    expect(peakSnapshot([])).toBeNull();
  });
});

describe("lpDelta results", () => {
  it("counts the wins and losses played in the window", () => {
    const history = [snap(0, 10, 10, 10), snap(3, 40, 12, 11), snap(6, 60, 13, 11)];
    const delta = lpDelta(history, 7 * day, base + 6 * day + 1000);
    expect(delta!.wins).toBe(3);
    expect(delta!.losses).toBe(1);
    expect(delta!.games).toBe(4);
  });
});
