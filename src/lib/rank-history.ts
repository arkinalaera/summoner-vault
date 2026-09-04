import type { RankSnapshot } from "@/types/account";
import { lpValue } from "@/lib/rank";

export const MAX_HISTORY_ENTRIES = 500;

function sameState(a: RankSnapshot, b: RankSnapshot): boolean {
  return (
    a.tier === b.tier &&
    (a.division ?? undefined) === (b.division ?? undefined) &&
    a.lp === b.lp &&
    a.wins === b.wins &&
    a.losses === b.losses
  );
}

/**
 * Appends a snapshot when it differs from the latest one. Returns a new array.
 * The history is kept chronological and capped to MAX_HISTORY_ENTRIES.
 */
export function appendSnapshot(history: RankSnapshot[] | undefined, next: RankSnapshot): RankSnapshot[] {
  const current = history ? [...history] : [];
  const last = current[current.length - 1];
  if (last && sameState(last, next)) {
    return current;
  }
  if (last && new Date(next.t).getTime() < new Date(last.t).getTime()) {
    // Never insert out of order; ignore stale observations.
    return current;
  }
  current.push(next);
  if (current.length > MAX_HISTORY_ENTRIES) {
    current.splice(0, current.length - MAX_HISTORY_ENTRIES);
  }
  return current;
}

export function snapshotLp(snapshot: RankSnapshot): number {
  return lpValue(snapshot.tier, snapshot.division, snapshot.lp);
}

export interface LpDelta {
  /** LP difference between the baseline and the latest snapshot */
  delta: number;
  /** wins/losses played in the window */
  games: number;
  wins: number;
  losses: number;
  /** the baseline snapshot used */
  baseline: RankSnapshot;
  latest: RankSnapshot;
  /** false when tracking started inside the window (delta is "since tracking began") */
  coversWindow: boolean;
}

/**
 * LP change over the last `windowMs`. Uses the most recent snapshot taken at or before the
 * window start as the baseline; if none exists, falls back to the earliest snapshot.
 * Returns null when there is less than two snapshots or when either end is unranked.
 */
export function lpDelta(
  history: RankSnapshot[] | undefined,
  windowMs: number,
  now: number = Date.now(),
): LpDelta | null {
  if (!history || history.length < 2) return null;
  const latest = history[history.length - 1];
  const windowStart = now - windowMs;

  let baseline: RankSnapshot | undefined;
  for (let i = history.length - 1; i >= 0; i--) {
    // Date.parse rather than `new Date(...).getTime()`: same result for these ISO stamps,
    // without allocating a Date for every snapshot walked. Histories run to 500 entries and
    // this scan happens per account, per row and inside the "LP this week" sort.
    if (Date.parse(history[i].t) <= windowStart) {
      baseline = history[i];
      break;
    }
  }
  const coversWindow = !!baseline;
  if (!baseline) baseline = history[0];
  if (baseline === latest) return null;

  const from = snapshotLp(baseline);
  const to = snapshotLp(latest);
  if (from < 0 || to < 0) return null;

  const wins = Math.max(0, latest.wins - baseline.wins);
  const losses = Math.max(0, latest.losses - baseline.losses);
  return {
    delta: to - from,
    games: wins + losses,
    wins,
    losses,
    baseline,
    latest,
    coversWindow,
  };
}

/** Best rank ever observed in a history (by LP value). */
export function peakSnapshot(history: RankSnapshot[] | undefined): RankSnapshot | null {
  if (!history || history.length === 0) return null;
  // The leader's LP is carried along, so each snapshot is valued once instead of twice.
  let best = history[0];
  let bestLp = snapshotLp(best);
  for (let i = 1; i < history.length; i++) {
    const lp = snapshotLp(history[i]);
    if (lp > bestLp) {
      best = history[i];
      bestLp = lp;
    }
  }
  return best;
}
