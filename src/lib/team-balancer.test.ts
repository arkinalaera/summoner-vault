import { describe, expect, it } from "vitest";
import type { Role } from "@/types/stats";
import { TEAM_ROLES, generateSplits, swapPlayers, type BalancerPlayer } from "@/lib/team-balancer";

/** Ten players, all "fill", with the ratings given. */
function roster(ratings: number[], roles: Role[][] = []): BalancerPlayer[] {
  return ratings.map((rating, i) => ({ id: `p${i}`, rating, roles: roles[i] ?? [] }));
}

const ALL_FIVE: Role[] = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"];

describe("generateSplits", () => {
  it("splits ten players into two teams of five", () => {
    const [best] = generateSplits(roster([5, 5, 5, 5, 5, 5, 5, 5, 5, 5]));

    expect(best.teams).toHaveLength(2);
    expect(best.teams[0].slots).toHaveLength(5);
    expect(best.teams[1].slots).toHaveLength(5);
    expect(best.teams[0].teamId).toBe(100);
    expect(best.teams[1].teamId).toBe(200);
  });

  it("uses every player exactly once", () => {
    const [best] = generateSplits(roster([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));

    const ids = best.teams.flatMap((t) => t.slots.map((s) => s.player.id)).sort();
    expect(ids).toEqual(["p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9"]);
  });

  it("gives each team one player per role", () => {
    const [best] = generateSplits(roster([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));

    for (const team of best.teams) {
      expect(team.slots.map((s) => s.role)).toEqual(TEAM_ROLES);
    }
  });

  it("finds the smallest possible rating gap", () => {
    // 1+2+3+4+10 = 20 and 5+6+7+8+9 = 35 is a bad split; a perfect 27/28 exists.
    const [best] = generateSplits(roster([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));

    expect(best.gap).toBe(1);
    expect(best.teams[0].total + best.teams[1].total).toBe(55);
  });

  it("reaches a zero gap when the ratings allow it", () => {
    const [best] = generateSplits(roster([10, 9, 8, 7, 6, 10, 9, 8, 7, 6]));

    expect(best.gap).toBe(0);
    expect(best.teams[0].total).toBe(40);
    expect(best.teams[1].total).toBe(40);
  });

  it("never returns a worse gap than the exhaustive optimum", () => {
    const ratings = [3, 7, 2, 9, 4, 6, 8, 1, 5, 10];
    const best = generateSplits(roster(ratings))[0];

    let optimum = Infinity;
    const total = ratings.reduce((a, b) => a + b, 0);
    for (let mask = 0; mask < 1 << 10; mask++) {
      let size = 0;
      let sum = 0;
      for (let i = 0; i < 10; i++) {
        if (mask & (1 << i)) {
          size++;
          sum += ratings[i];
        }
      }
      if (size === 5) optimum = Math.min(optimum, Math.abs(total - 2 * sum));
    }
    expect(best.gap).toBe(optimum);
  });

  it("returns the splits ordered by gap", () => {
    const splits = generateSplits(roster([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));

    expect(splits.length).toBeGreaterThan(1);
    for (let i = 1; i < splits.length; i++) {
      expect(splits[i].gap).toBeGreaterThanOrEqual(splits[i - 1].gap);
    }
  });

  it("is deterministic", () => {
    const ratings = [4, 8, 2, 6, 9, 3, 7, 5, 1, 10];
    const first = generateSplits(roster(ratings));
    const second = generateSplits(roster(ratings));

    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it("rejects a roster that is not exactly ten players", () => {
    expect(() => generateSplits(roster([1, 2, 3, 4, 5, 6, 7, 8, 9]))).toThrow(/ten players/i);
  });
});

describe("role assignment", () => {
  it("gives everyone a preferred role when one such assignment exists", () => {
    // Two full comps, each player wanting exactly one role.
    const roles: Role[][] = [["TOP"], ["JUNGLE"], ["MIDDLE"], ["BOTTOM"], ["UTILITY"], ["TOP"], ["JUNGLE"], ["MIDDLE"], ["BOTTOM"], ["UTILITY"]];
    const [best] = generateSplits(roster([5, 5, 5, 5, 5, 5, 5, 5, 5, 5], roles));

    expect(best.autofills).toBe(0);
    for (const team of best.teams) {
      for (const slot of team.slots) {
        expect(slot.player.roles).toContain(slot.role);
        expect(slot.autofilled).toBe(false);
      }
    }
  });

  it("treats a player with no preferred role as a fill", () => {
    const [best] = generateSplits(roster([5, 5, 5, 5, 5, 5, 5, 5, 5, 5]));

    expect(best.autofills).toBe(0);
    expect(best.teams.every((t) => t.slots.every((s) => !s.autofilled))).toBe(true);
  });

  it("marks the players it had to move off their preferred roles", () => {
    // Three junglers, two teams: one of them has to play something else.
    const roles: Role[][] = [["JUNGLE"], ["JUNGLE"], ["JUNGLE"], [], [], [], [], [], [], []];
    const [best] = generateSplits(roster([5, 5, 5, 5, 5, 5, 5, 5, 5, 5], roles));

    expect(best.autofills).toBe(1);
    const autofilled = best.teams.flatMap((t) => t.slots).filter((s) => s.autofilled);
    expect(autofilled).toHaveLength(1);
    expect(autofilled[0].player.roles).toEqual(["JUNGLE"]);
    expect(autofilled[0].role).not.toBe("JUNGLE");
  });

  it("prefers fewer autofills once the gap is settled", () => {
    // Every rating is 5, so every split has gap 0 and only roles can decide.
    const roles: Role[][] = [["TOP"], ["TOP"], ["JUNGLE"], ["JUNGLE"], ["MIDDLE"], ["MIDDLE"], ["BOTTOM"], ["BOTTOM"], ["UTILITY"], ["UTILITY"]];
    const [best] = generateSplits(roster([5, 5, 5, 5, 5, 5, 5, 5, 5, 5], roles));

    expect(best.gap).toBe(0);
    expect(best.autofills).toBe(0);
  });

  it("keeps the gap smaller even when that costs autofills", () => {
    // The only gap-0 split separates the two mid-laners onto different teams.
    const ratings = [10, 10, 1, 1, 1, 1, 1, 1, 1, 1];
    const roles: Role[][] = [["MIDDLE"], ["MIDDLE"], ALL_FIVE, ALL_FIVE, ALL_FIVE, ALL_FIVE, ALL_FIVE, ALL_FIVE, ALL_FIVE, ALL_FIVE];
    const [best] = generateSplits(roster(ratings, roles));

    expect(best.gap).toBe(0);
    expect(best.autofills).toBe(0);
    const midTeams = best.teams.map((t) => t.slots.find((s) => s.role === "MIDDLE")!.player.rating);
    expect(midTeams.sort()).toEqual([10, 10]);
  });

  it("spreads autofills across both teams rather than piling them on one", () => {
    // Four players can only support; two of them must be autofilled, one per team.
    const roles: Role[][] = [["UTILITY"], ["UTILITY"], ["UTILITY"], ["UTILITY"], ALL_FIVE, ALL_FIVE, ALL_FIVE, ALL_FIVE, ALL_FIVE, ALL_FIVE];
    const [best] = generateSplits(roster([5, 5, 5, 5, 5, 5, 5, 5, 5, 5], roles));

    expect(best.autofills).toBe(2);
    expect(best.autofillSpread).toBe(0);
    expect(best.teams[0].autofills).toBe(1);
    expect(best.teams[1].autofills).toBe(1);
  });
});

describe("locked players", () => {
  it("keeps a locked player on the team they were pinned to", () => {
    const players = roster([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    players[0].lockedTeam = 200;
    players[9].lockedTeam = 200;

    for (const split of generateSplits(players)) {
      const red = split.teams.find((t) => t.teamId === 200)!;
      const ids = red.slots.map((s) => s.player.id);
      expect(ids).toContain("p0");
      expect(ids).toContain("p9");
    }
  });

  it("finds the best gap the locks still allow, not the unconstrained one", () => {
    const players = roster([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const i of [7, 8, 9]) players[i].lockedTeam = 100; // ratings 8, 9, 10
    const [best] = generateSplits(players);

    // Blue already holds 27, so the cheapest pair left is 1 + 2: 30 against 25.
    // Unconstrained the optimum would be a gap of 1, and the locks must not fake it.
    const blue = best.teams.find((t) => t.teamId === 100)!;
    expect(blue.total).toBe(30);
    expect(best.gap).toBe(5);
  });

  it("rejects locks that cannot be satisfied", () => {
    const players = roster([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (let i = 0; i < 6; i++) players[i].lockedTeam = 100;

    expect(() => generateSplits(players)).toThrow(/lock/i);
  });
});

describe("swapPlayers", () => {
  it("moves each player to the other team", () => {
    const [split] = generateSplits(roster([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));
    const blueId = split.teams[0].slots[0].player.id;
    const redId = split.teams[1].slots[0].player.id;

    const swapped = swapPlayers(split, blueId, redId);

    expect(swapped.teams[0].slots.map((s) => s.player.id)).toContain(redId);
    expect(swapped.teams[1].slots.map((s) => s.player.id)).toContain(blueId);
    expect(swapped.teams[0].slots.map((s) => s.player.id)).not.toContain(blueId);
  });

  it("recomputes the gap so the cost of the trade is visible", () => {
    // Sums reachable with five of these are 25, 26, 30 and 31, so the best is 26 vs 30.
    const [split] = generateSplits(roster([5, 5, 5, 5, 5, 5, 5, 5, 6, 10]));
    expect(split.gap).toBe(4);

    const lightSide = split.teams[0].total < split.teams[1].total ? 0 : 1;
    const six = split.teams[lightSide].slots.find((s) => s.player.rating === 6)!.player.id;
    const five = split.teams[1 - lightSide].slots.find((s) => s.player.rating === 5)!.player.id;

    const swapped = swapPlayers(split, six, five);

    // Trading the 6 for a 5 pushes the teams further apart: 25 against 31.
    expect(swapped.gap).toBe(6);
    expect(swapped.teams[0].total + swapped.teams[1].total).toBe(56);
  });

  it("reassigns roles after the trade instead of keeping stale ones", () => {
    const roles: Role[][] = [["TOP"], ["JUNGLE"], ["MIDDLE"], ["BOTTOM"], ["UTILITY"], ["TOP"], ["JUNGLE"], ["MIDDLE"], ["BOTTOM"], ["UTILITY"]];
    const [split] = generateSplits(roster([5, 5, 5, 5, 5, 5, 5, 5, 5, 5], roles));
    const top = split.teams[0].slots.find((s) => s.role === "TOP")!.player.id;
    const otherTop = split.teams[1].slots.find((s) => s.role === "TOP")!.player.id;

    const swapped = swapPlayers(split, top, otherTop);

    // Two top laners traded straight across: every team still has a full comp.
    expect(swapped.autofills).toBe(0);
    for (const team of swapped.teams) {
      for (const slot of team.slots) expect(slot.player.roles).toContain(slot.role);
    }
  });

  it("refuses to swap two players of the same team", () => {
    const [split] = generateSplits(roster([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));
    const [a, b] = split.teams[0].slots.map((s) => s.player.id);

    expect(() => swapPlayers(split, a, b)).toThrow(/same team/i);
  });

  it("refuses a player that is not in the split", () => {
    const [split] = generateSplits(roster([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));
    const present = split.teams[0].slots[0].player.id;

    expect(() => swapPlayers(split, present, "nobody")).toThrow(/both players/i);
  });
});
