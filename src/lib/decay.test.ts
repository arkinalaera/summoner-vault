import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accountDecay, decayFieldsFor, decayInstant, DECAY_STALE_AFTER_DAYS, getAdjustedDecayDays, getDecayInfo } from "./decay";

const DAY = 24 * 60 * 60 * 1000;

describe("decay estimation", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("has nothing to report when the queue does not decay", () => {
    expect(getAdjustedDecayDays(undefined, undefined)).toBeUndefined();
    // -1 is how the client says "not applicable"
    expect(getAdjustedDecayDays(-1, "2026-08-01T00:00:00Z")).toBeUndefined();
  });

  it("returns the stored value when the reading has no date", () => {
    expect(getAdjustedDecayDays(10, undefined)).toBe(10);
  });

  it("subtracts one day per 2 AM passage since the last reading", () => {
    const lastUpdate = new Date(2026, 7, 20, 10, 0, 0); // Aug 20, 10:00 local
    vi.setSystemTime(new Date(2026, 7, 22, 10, 0, 0)); // two 2 AM passages later
    expect(getAdjustedDecayDays(5, lastUpdate.toISOString())).toBe(3);
  });

  it("does not tick before the first 2 AM", () => {
    const lastUpdate = new Date(2026, 7, 20, 10, 0, 0);
    vi.setSystemTime(new Date(2026, 7, 20, 23, 0, 0));
    expect(getAdjustedDecayDays(5, lastUpdate.toISOString())).toBe(5);
  });

  it("floors the estimate at zero and flags it as an estimate", () => {
    const lastUpdate = new Date(2026, 7, 1, 10, 0, 0);
    vi.setSystemTime(new Date(2026, 7, 25, 10, 0, 0));
    const info = getDecayInfo(3, lastUpdate.toISOString());
    expect(info.days).toBe(0);
    expect(info.isEstimate).toBe(true);
    expect(info.isStale).toBe(false);
  });

  it("is not an estimate when no day passed", () => {
    const lastUpdate = new Date(2026, 7, 20, 10, 0, 0);
    vi.setSystemTime(new Date(2026, 7, 20, 12, 0, 0));
    expect(getDecayInfo(5, lastUpdate.toISOString()).isEstimate).toBe(false);
  });
});

describe("stale readings", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reports a reading older than the decay bank as unknown instead of zero", () => {
    const lastUpdate = new Date(2026, 5, 29, 10, 0, 0); // Jun 29
    vi.setSystemTime(new Date(2026, 7, 31, 10, 0, 0)); // Aug 31 — 63 days later
    const info = getDecayInfo(4, lastUpdate.toISOString());
    expect(info.days).toBeUndefined();
    expect(info.isStale).toBe(true);
    expect(info.ageDays).toBeGreaterThan(DECAY_STALE_AFTER_DAYS);
  });

  it("keeps estimating inside the window, so a real warning is not silenced", () => {
    const lastUpdate = new Date(2026, 7, 20, 10, 0, 0);
    vi.setSystemTime(new Date(2026, 7, 25, 10, 0, 0)); // 5 days later
    const info = getDecayInfo(3, lastUpdate.toISOString());
    expect(info.days).toBe(0);
    expect(info.isStale).toBe(false);
  });

  it("treats the staleness threshold as inclusive", () => {
    const lastUpdate = new Date(2026, 6, 1, 10, 0, 0);
    vi.setSystemTime(new Date(lastUpdate.getTime() + DECAY_STALE_AFTER_DAYS * DAY - 1000));
    expect(getDecayInfo(28, lastUpdate.toISOString()).isStale).toBe(false);
    vi.setSystemTime(new Date(lastUpdate.getTime() + DECAY_STALE_AFTER_DAYS * DAY + 1000));
    expect(getDecayInfo(28, lastUpdate.toISOString()).isStale).toBe(true);
  });
});

describe("exact decay instant", () => {
  const now = new Date("2026-08-31T12:00:00Z").getTime();

  it("keeps the instant when the client's two readings agree", () => {
    expect(decayInstant(4, 4 * DAY, now)).toBe(new Date(now + 4 * DAY).toISOString());
    // rounding to the same day still agrees
    expect(decayInstant(3, 3.6 * DAY, now)).toBeDefined();
  });

  it("drops the instant when the readings disagree", () => {
    expect(decayInstant(4, 20 * DAY, now)).toBeUndefined();
    expect(decayInstant(28, 2 * DAY, now)).toBeUndefined();
  });

  it("ignores missing or non-positive durations", () => {
    expect(decayInstant(4, -1, now)).toBeUndefined();
    expect(decayInstant(4, 0, now)).toBeUndefined();
    expect(decayInstant(-1, 4 * DAY, now)).toBeUndefined();
  });

  it("counts down from the instant instead of estimating", () => {
    const lastUpdate = new Date(now - 2 * DAY).toISOString();
    const at = new Date(now + 3.2 * DAY).toISOString();
    const info = getDecayInfo(5, lastUpdate, at, now);
    expect(info.days).toBe(4); // 3.2 days left rounds up to 4
    expect(info.isExact).toBe(true);
    expect(info.isEstimate).toBe(false);
  });

  it("reports zero once the instant has passed", () => {
    const lastUpdate = new Date(now - 2 * DAY).toISOString();
    const info = getDecayInfo(1, lastUpdate, new Date(now - DAY).toISOString(), now);
    expect(info.days).toBe(0);
    expect(info.isExact).toBe(true);
  });

  it("never trusts an instant attached to a stale reading", () => {
    const lastUpdate = new Date(now - 60 * DAY).toISOString();
    const info = getDecayInfo(4, lastUpdate, new Date(now - 56 * DAY).toISOString(), now);
    expect(info.days).toBeUndefined();
    expect(info.isStale).toBe(true);
  });
});

describe("decayFieldsFor", () => {
  const now = new Date("2026-08-31T12:00:00Z").getTime();

  it("maps a client reading to account fields", () => {
    const fields = decayFieldsFor({ days: 4, inMs: 4 * DAY }, { days: 12, inMs: 12 * DAY }, now);
    expect(fields).toMatchObject({
      soloDecayDays: 4,
      flexDecayDays: 12,
      soloDecayAt: new Date(now + 4 * DAY).toISOString(),
      flexDecayAt: new Date(now + 12 * DAY).toISOString(),
      decayLastUpdated: new Date(now).toISOString(),
    });
  });

  it("clears a queue the client reports as not decaying", () => {
    const fields = decayFieldsFor({ days: -1 }, { days: -1 }, now);
    expect(fields.soloDecayDays).toBeUndefined();
    expect(fields.flexDecayDays).toBeUndefined();
    expect(fields.soloDecayAt).toBeUndefined();
    expect(fields.decayLastUpdated).toBe(new Date(now).toISOString());
  });

  it("keeps the day count when the exact duration is missing", () => {
    const fields = decayFieldsFor({ days: 7 }, { days: -1, inMs: -1 }, now);
    expect(fields.soloDecayDays).toBe(7);
    expect(fields.soloDecayAt).toBeUndefined();
  });
});

describe("accountDecay", () => {
  const now = new Date("2026-08-31T12:00:00Z").getTime();

  it("reads the right queue off an account", () => {
    const account = {
      soloDecayDays: 4,
      flexDecayDays: 12,
      soloDecayAt: new Date(now + 4 * DAY).toISOString(),
      decayLastUpdated: new Date(now - DAY).toISOString(),
    };
    expect(accountDecay(account, "solo", now)).toMatchObject({ days: 4, isExact: true });
    expect(accountDecay(account, "flex", now)).toMatchObject({ days: 11, isExact: false, isEstimate: true });
  });

  it("returns unknown for an account without decay data", () => {
    expect(accountDecay({}, "solo", now)).toMatchObject({ days: undefined, isStale: false });
  });
});
