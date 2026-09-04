import type { Role } from "@/types/stats";

/**
 * Splits ten rated players into two teams of five and hands each player a role.
 *
 * The search is exhaustive, not a heuristic: 126 ways to cut ten players in half
 * (252 once pinned players make the two sides distinguishable), each scored against
 * all 120 role permutations per team. That is roughly 30 000 operations — far cheaper
 * than any reason to approximate, and it makes the answer provably optimal.
 *
 * Pure by design: no React, no League client, no I/O. Everything here is unit-tested.
 */

export type TeamId = 100 | 200;

/** The five positions of a Summoner's Rift team, in the order they are displayed. */
export const TEAM_ROLES: Role[] = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"];

export const TEAM_SIZE = TEAM_ROLES.length;
export const ROSTER_SIZE = TEAM_SIZE * 2;

export interface BalancerPlayer {
  id: string;
  /** 1–10; the only number the balance is computed from. */
  rating: number;
  /** Roles the player is happy with. Empty means "fill": every role suits them. */
  roles: Role[];
  /** Pins the player to one side across regenerations. */
  lockedTeam?: TeamId;
}

export interface BalancedSlot<P extends BalancerPlayer = BalancerPlayer> {
  player: P;
  role: Role;
  /** true when the player had preferences and none of them could be honoured. */
  autofilled: boolean;
}

export interface BalancedTeam<P extends BalancerPlayer = BalancerPlayer> {
  teamId: TeamId;
  /** Always five, ordered TOP → UTILITY. */
  slots: BalancedSlot<P>[];
  total: number;
  autofills: number;
}

export interface BalancedSplit<P extends BalancerPlayer = BalancerPlayer> {
  teams: [BalancedTeam<P>, BalancedTeam<P>];
  /** Absolute difference between the two teams' rating totals. */
  gap: number;
  autofills: number;
  /** Difference in autofill count between the teams — 0 when the pain is shared. */
  autofillSpread: number;
}

export class BalancerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BalancerError";
  }
}

// ---------------------------------------------------------------- role assignment

/** The 120 orderings of five slots, generated once in a fixed order so results are stable. */
const PERMUTATIONS: number[][] = (function permute(values: number[]): number[][] {
  if (values.length <= 1) return [values];
  const out: number[][] = [];
  for (let i = 0; i < values.length; i++) {
    const rest = [...values.slice(0, i), ...values.slice(i + 1)];
    for (const tail of permute(rest)) out.push([values[i], ...tail]);
  }
  return out;
})([0, 1, 2, 3, 4]);

/** A player with no stated preference fits anywhere; otherwise the role must be on their list. */
function suits(player: BalancerPlayer, role: Role): boolean {
  return player.roles.length === 0 || player.roles.includes(role);
}

/**
 * Hands the five players of one team their roles, minimising autofills.
 * All 120 orderings are tried, so the assignment is optimal rather than greedy.
 */
function assignRoles<P extends BalancerPlayer>(members: P[], teamId: TeamId): BalancedTeam<P> {
  // Which of the five players fits which of the five roles, resolved once (25 lookups)
  // instead of once per role of each of the 120 orderings (600 lookups).
  const fits: boolean[][] = [];
  let total = 0;
  for (let p = 0; p < TEAM_SIZE; p++) {
    const player = members[p];
    total += player.rating;
    const row: boolean[] = [];
    for (let r = 0; r < TEAM_SIZE; r++) row.push(suits(player, TEAM_ROLES[r]));
    fits.push(row);
  }

  let bestOrder = PERMUTATIONS[0];
  let bestCost = Infinity;

  for (const order of PERMUTATIONS) {
    let cost = 0;
    for (let r = 0; r < TEAM_SIZE; r++) {
      if (!fits[order[r]][r]) cost++;
    }
    // Strictly better only, so the first optimal ordering wins and ties stay deterministic.
    if (cost < bestCost) {
      bestCost = cost;
      bestOrder = order;
      if (cost === 0) break;
    }
  }

  const slots = bestOrder.map((playerIndex, r) => ({
    player: members[playerIndex],
    role: TEAM_ROLES[r],
    autofilled: !fits[playerIndex][r],
  }));

  return {
    teamId,
    slots,
    total,
    autofills: bestCost,
  };
}

// ---------------------------------------------------------------- ordering

/** Blue's player ids, so that otherwise-equal splits always sort the same way. */
function tieBreak<P extends BalancerPlayer>(split: BalancedSplit<P>): string {
  return split.teams[0].slots
    .map((s) => s.player.id)
    .sort()
    .join(",");
}

// A shared collator: `localeCompare` builds a new one on every call, and the tie-break
// runs on every comparison of the final sort.
const tieBreakCollator = new Intl.Collator();

/**
 * A split with its tie-break key resolved once. Computing the key inside the comparator
 * would rebuild, re-sort and re-join a five-element array on each of the ~2 000
 * comparisons the final sort makes.
 */
interface KeyedSplit<P extends BalancerPlayer> {
  split: BalancedSplit<P>;
  key: string;
}

/**
 * Balance first, roles second — the order the user asked for.
 * Gap, then total autofills, then how evenly those autofills fall on the two teams.
 */
function compareSplits<P extends BalancerPlayer>(a: KeyedSplit<P>, b: KeyedSplit<P>): number {
  return (
    a.split.gap - b.split.gap ||
    a.split.autofills - b.split.autofills ||
    a.split.autofillSpread - b.split.autofillSpread ||
    tieBreakCollator.compare(a.key, b.key)
  );
}

// ---------------------------------------------------------------- search

function buildSplit<P extends BalancerPlayer>(blue: P[], red: P[]): BalancedSplit<P> {
  const teams: [BalancedTeam<P>, BalancedTeam<P>] = [assignRoles(blue, 100), assignRoles(red, 200)];
  return {
    teams,
    gap: Math.abs(teams[0].total - teams[1].total),
    autofills: teams[0].autofills + teams[1].autofills,
    autofillSpread: Math.abs(teams[0].autofills - teams[1].autofills),
  };
}

/**
 * Every legal way to split the roster, best first.
 *
 * The caller gets the whole ranked list rather than a single answer: showing the next
 * proposal is then just stepping through it, which is how a player trades one point of
 * gap for a complete team composition without needing a weighting slider.
 */
export function generateSplits<P extends BalancerPlayer>(players: P[]): BalancedSplit<P>[] {
  if (players.length !== ROSTER_SIZE) {
    throw new BalancerError(`A custom game needs exactly ten players (got ${players.length}).`);
  }

  const locked = players.filter((p) => p.lockedTeam);
  for (const teamId of [100, 200] as TeamId[]) {
    const count = locked.filter((p) => p.lockedTeam === teamId).length;
    if (count > TEAM_SIZE) {
      throw new BalancerError(`${count} players are locked to the same team, which only holds ${TEAM_SIZE}.`);
    }
  }

  const keyed: KeyedSplit<P>[] = [];
  for (let mask = 0; mask < 1 << ROSTER_SIZE; mask++) {
    // Reject the 772 masks that do not cut the roster in half before allocating any team.
    let size = 0;
    for (let bits = mask; bits; bits &= bits - 1) size++;
    if (size !== TEAM_SIZE) continue;
    // Without pins the two sides are interchangeable, so only keep one of each mirror pair.
    if (locked.length === 0 && !(mask & 1)) continue;
    const blue: P[] = [];
    const red: P[] = [];
    for (let i = 0; i < ROSTER_SIZE; i++) {
      (mask & (1 << i) ? blue : red).push(players[i]);
    }
    if (locked.some((p) => (p.lockedTeam === 100 ? !blue.includes(p) : !red.includes(p)))) continue;
    const split = buildSplit(blue, red);
    keyed.push({ split, key: tieBreak(split) });
  }

  return keyed.sort(compareSplits).map((entry) => entry.split);
}

/**
 * Trades two players between the teams of an existing split.
 *
 * Roles are reassigned optimally afterwards, so the totals and the autofill count the
 * user reads back are the real cost of the trade rather than a stale figure.
 */
export function swapPlayers<P extends BalancerPlayer>(split: BalancedSplit<P>, firstId: string, secondId: string): BalancedSplit<P> {
  const sides = split.teams.map((team) => team.slots.map((slot) => slot.player));
  const locate = (id: string) => {
    for (let side = 0; side < sides.length; side++) {
      const index = sides[side].findIndex((player) => player.id === id);
      if (index >= 0) return { side, index };
    }
    return null;
  };

  const first = locate(firstId);
  const second = locate(secondId);
  if (!first || !second) throw new BalancerError("Both players must be in the split to swap them.");
  if (first.side === second.side) throw new BalancerError("Both players are on the same team, so swapping them would change nothing.");

  const moved = sides[first.side][first.index];
  sides[first.side][first.index] = sides[second.side][second.index];
  sides[second.side][second.index] = moved;

  const blueSide = split.teams[0].teamId === 100 ? 0 : 1;
  return buildSplit(sides[blueSide], sides[1 - blueSide]);
}
