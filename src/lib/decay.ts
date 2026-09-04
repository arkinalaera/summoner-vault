/**
 * Ranked decay countdowns.
 *
 * The League client is the only source of decay: it reports how many days are left before a
 * queue starts losing LP. That reading ages between two client sessions, so the remaining days
 * are estimated by counting the 2 AM boundaries (server time) that went by since it was taken.
 *
 * The estimate is a lower bound: it assumes the player never queued since. Past
 * DECAY_STALE_AFTER_DAYS it says nothing at all, so it is reported as unknown rather than as a
 * confident "0 days" that would raise false alarms.
 *
 * When the client also gives the exact instant the queue starts decaying, that instant is used
 * and no estimation happens.
 */

const DECAY_HOUR = 2; // decay ticks at 2 AM server time
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Riot banks at most 28 days of decay protection, so a reading older than this cannot say
 * anything about today — the account either decayed long ago or was played and re-banked.
 */
export const DECAY_STALE_AFTER_DAYS = 35;

/** Next 2 AM strictly after the given date. */
function getNext2AM(date: Date): Date {
  const next = new Date(date);
  next.setHours(DECAY_HOUR, 0, 0, 0);
  if (date.getHours() >= DECAY_HOUR) {
    next.setDate(next.getDate() + 1);
  }
  return next;
}

/** How many times 2 AM went by between two dates. */
function count2AMPassages(from: Date, to: Date): number {
  if (to <= from) return 0;
  const first2AM = getNext2AM(from);
  if (first2AM > to) return 0;
  return Math.floor((to.getTime() - first2AM.getTime()) / DAY_MS) + 1;
}

export interface DecayInfo {
  /** Days left before this queue decays; undefined when unknown or not applicable. */
  days: number | undefined;
  /** The count was estimated from elapsed time rather than read from the client. */
  isEstimate: boolean;
  /** The stored reading is too old to say anything — ask the client again. */
  isStale: boolean;
  /** The count comes from an exact instant reported by the client. */
  isExact: boolean;
  /** Age of the stored reading, in days. */
  ageDays?: number;
}

const UNKNOWN: DecayInfo = { days: undefined, isEstimate: false, isStale: false, isExact: false };

/**
 * Days left before a queue decays, from a stored client reading.
 *
 * @param originalDays days reported by the client (negative or undefined = does not decay)
 * @param lastUpdated  ISO date of that reading
 * @param decayAt      ISO instant the queue starts decaying, when the client gave an exact one
 */
export function getDecayInfo(
  originalDays: number | undefined,
  lastUpdated: string | undefined,
  decayAt?: string,
  now: number = Date.now(),
): DecayInfo {
  if (originalDays === undefined || originalDays < 0) return { ...UNKNOWN };
  if (!lastUpdated) return { ...UNKNOWN, days: originalDays };

  const updatedMs = new Date(lastUpdated).getTime();
  if (Number.isNaN(updatedMs)) return { ...UNKNOWN, days: originalDays };

  const ageDays = Math.max(0, (now - updatedMs) / DAY_MS);
  if (ageDays > DECAY_STALE_AFTER_DAYS) return { ...UNKNOWN, isStale: true, ageDays };

  // An exact instant needs no estimation — it stays right as time passes.
  if (decayAt) {
    const decayMs = new Date(decayAt).getTime();
    if (!Number.isNaN(decayMs)) {
      return { days: Math.max(0, Math.ceil((decayMs - now) / DAY_MS)), isEstimate: false, isStale: false, isExact: true, ageDays };
    }
  }

  const ticks = count2AMPassages(new Date(updatedMs), new Date(now));
  return { days: Math.max(0, originalDays - ticks), isEstimate: ticks > 0, isStale: false, isExact: false, ageDays };
}

/** Days left, or undefined when unknown. Shorthand for `getDecayInfo(...).days`. */
export function getAdjustedDecayDays(
  originalDays: number | undefined,
  lastUpdated: string | undefined,
  decayAt?: string,
  now: number = Date.now(),
): number | undefined {
  return getDecayInfo(originalDays, lastUpdated, decayAt, now).days;
}

/** The decay-related fields stored on an account. */
export interface AccountDecayFields {
  soloDecayDays?: number;
  flexDecayDays?: number;
  soloDecayAt?: string;
  flexDecayAt?: string;
  decayLastUpdated?: string;
}

/** Decay state of one queue of an account. */
export function accountDecay(account: AccountDecayFields, queue: "solo" | "flex", now: number = Date.now()): DecayInfo {
  const days = queue === "solo" ? account.soloDecayDays : account.flexDecayDays;
  const at = queue === "solo" ? account.soloDecayAt : account.flexDecayAt;
  return getDecayInfo(days, account.decayLastUpdated, at, now);
}

/** Worst (soonest) decay across both queues, or null when neither is known. */
export function worstAccountDecay(account: AccountDecayFields, now: number = Date.now()): number | null {
  const values = [accountDecay(account, "solo", now).days, accountDecay(account, "flex", now).days].filter(
    (d): d is number => d !== undefined && d >= 0,
  );
  return values.length ? Math.min(...values) : null;
}

/**
 * Absolute instant at which a queue starts decaying, from the client's own countdown.
 *
 * The client exposes both a day count and a duration in milliseconds. They are only used
 * together when they agree (± 1 day): should the meaning of the duration ever change, the
 * countdown silently falls back to the day-based estimate instead of showing a wrong date.
 */
export function decayInstant(decayDays: number, decayInMs: number | undefined, now: number = Date.now()): string | undefined {
  if (!Number.isFinite(decayDays) || decayDays < 0) return undefined;
  if (decayInMs === undefined || !Number.isFinite(decayInMs) || decayInMs <= 0) return undefined;
  if (Math.abs(Math.round(decayInMs / DAY_MS) - decayDays) > 1) return undefined;
  return new Date(now + decayInMs).toISOString();
}

/** One queue as reported by the League client. */
export interface DecayReading {
  /** Days until decay; negative means the queue does not decay. */
  days: number;
  /** Milliseconds until decay, when the client provides them. */
  inMs?: number;
}

/**
 * Turns a pair of client readings into the fields stored on an account.
 * A queue the client reports as not decaying is cleared, which is how an account that climbed
 * out of the decay range (or was played) loses its countdown.
 */
export function decayFieldsFor(solo: DecayReading, flex: DecayReading, now: number = Date.now()): Required<Pick<AccountDecayFields, "decayLastUpdated">> & AccountDecayFields {
  return {
    soloDecayDays: solo.days >= 0 ? solo.days : undefined,
    flexDecayDays: flex.days >= 0 ? flex.days : undefined,
    soloDecayAt: solo.days >= 0 ? decayInstant(solo.days, solo.inMs, now) : undefined,
    flexDecayAt: flex.days >= 0 ? decayInstant(flex.days, flex.inMs, now) : undefined,
    decayLastUpdated: new Date(now).toISOString(),
  };
}
