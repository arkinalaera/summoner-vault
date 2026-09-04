import { describe, expect, it } from "vitest";
import type { Account } from "@/types/account";
import { vaultOverview } from "./overview";

const DAY = 24 * 60 * 60 * 1000;

function account(overrides: Partial<Account>): Account {
  return {
    id: Math.random().toString(36).slice(2),
    accountName: "",
    summonerName: "Name#EUW",
    region: "EUW",
    rankTier: "Diamond",
    rankDivision: "IV",
    gamesCount: 20,
    login: "l",
    password: "p",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("vaultOverview decay alerts", () => {
  it("counts an account that really is about to decay", () => {
    const overview = vaultOverview([account({ soloDecayDays: 2, decayLastUpdated: new Date().toISOString() })]);
    expect(overview.decayAlerts).toHaveLength(1);
    expect(overview.decayAlerts[0].days).toBe(2);
  });

  it("does not raise an alert from a reading older than the decay bank", () => {
    const stale = new Date(Date.now() - 70 * DAY).toISOString();
    const overview = vaultOverview([account({ soloDecayDays: 28, flexDecayDays: 24, decayLastUpdated: stale })]);
    expect(overview.decayAlerts).toEqual([]);
  });

  it("prefers the exact instant the client reported over the estimate", () => {
    const overview = vaultOverview([
      account({
        soloDecayDays: 9,
        soloDecayAt: new Date(Date.now() + 5 * DAY).toISOString(),
        decayLastUpdated: new Date(Date.now() - 4 * DAY).toISOString(),
      }),
    ]);
    expect(overview.decayAlerts[0].days).toBe(5);
  });
});
