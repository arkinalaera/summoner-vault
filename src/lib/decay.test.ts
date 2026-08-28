import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAdjustedDecayDays, getDecayInfo } from "./decay";

describe("decay estimation", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns the stored value when nothing is known", () => {
    expect(getAdjustedDecayDays(undefined, undefined)).toBeUndefined();
    expect(getAdjustedDecayDays(-1, "2026-08-01T00:00:00Z")).toBe(-1);
    expect(getAdjustedDecayDays(10, undefined)).toBe(10);
  });

  it("subtracts one day per 2 AM passage since the last update", () => {
    const lastUpdate = new Date(2026, 7, 20, 10, 0, 0); // Aug 20, 10:00 local
    vi.setSystemTime(new Date(2026, 7, 22, 10, 0, 0)); // two 2 AM passages later
    expect(getAdjustedDecayDays(5, lastUpdate.toISOString())).toBe(3);
  });

  it("does not tick before the first 2 AM", () => {
    const lastUpdate = new Date(2026, 7, 20, 10, 0, 0);
    vi.setSystemTime(new Date(2026, 7, 20, 23, 0, 0));
    expect(getAdjustedDecayDays(5, lastUpdate.toISOString())).toBe(5);
  });

  it("never goes below zero and flags estimates", () => {
    const lastUpdate = new Date(2026, 7, 1, 10, 0, 0);
    vi.setSystemTime(new Date(2026, 7, 25, 10, 0, 0));
    const info = getDecayInfo(3, lastUpdate.toISOString());
    expect(info.days).toBe(0);
    expect(info.isEstimate).toBe(true);
  });

  it("is not an estimate when no day passed", () => {
    const lastUpdate = new Date(2026, 7, 20, 10, 0, 0);
    vi.setSystemTime(new Date(2026, 7, 20, 12, 0, 0));
    expect(getDecayInfo(5, lastUpdate.toISOString()).isEstimate).toBe(false);
  });
});
