import { describe, expect, it } from "vitest";
import type { Account } from "@/types/account";
import { collectTags, filterAccounts, hasActiveFilters, EMPTY_FILTERS, sortAccounts } from "./account-sort";

function account(overrides: Partial<Account>): Account {
  return {
    id: overrides.id ?? Math.random().toString(36).slice(2),
    accountName: "",
    summonerName: "Name#EUW",
    region: "EUW",
    rankTier: "Unranked",
    gamesCount: 0,
    login: "l",
    password: "p",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("sortAccounts", () => {
  it("sorts by rank with unranked last", () => {
    const list = [
      account({ id: "u", rankTier: "Unranked" }),
      account({ id: "g", rankTier: "Gold", rankDivision: "II", leaguePoints: 40 }),
      account({ id: "m", rankTier: "Master", leaguePoints: 120 }),
    ];
    expect(sortAccounts(list, "rank").map((a) => a.id)).toEqual(["m", "g", "u"]);
  });

  it("sorts by decay urgency, unknown last", () => {
    const now = new Date().toISOString();
    const list = [
      account({ id: "none" }),
      account({ id: "far", soloDecayDays: 20, decayLastUpdated: now }),
      account({ id: "soon", soloDecayDays: 2, decayLastUpdated: now }),
    ];
    expect(sortAccounts(list, "decay").map((a) => a.id)).toEqual(["soon", "far", "none"]);
  });

  it("ignores decay readings too old to mean anything", () => {
    const stale = new Date(Date.now() - 70 * 24 * 60 * 60 * 1000).toISOString();
    const fresh = new Date().toISOString();
    const list = [
      account({ id: "stale", soloDecayDays: 4, decayLastUpdated: stale }),
      account({ id: "fresh", soloDecayDays: 9, decayLastUpdated: fresh }),
    ];
    // The stale account would estimate to 0 days and hijack the top spot
    expect(sortAccounts(list, "decay").map((a) => a.id)).toEqual(["fresh", "stale"]);
  });

  it("sorts by name case-insensitively and keeps custom order", () => {
    const list = [account({ id: "b", summonerName: "bravo#EUW" }), account({ id: "a", summonerName: "Alpha#EUW" })];
    expect(sortAccounts(list, "name").map((a) => a.id)).toEqual(["a", "b"]);
    expect(sortAccounts(list, "custom").map((a) => a.id)).toEqual(["b", "a"]);
  });
});

describe("filterAccounts", () => {
  const list = [
    account({ id: "1", summonerName: "Faker#KR1", region: "KR", rankTier: "Challenger", tags: ["Main"] }),
    account({ id: "2", summonerName: "Smurf#EUW", accountName: "alt", region: "EUW", rankTier: "Gold", flexRankTier: "Platinum", tags: ["Smurf"] }),
  ];

  it("matches query against name, label and tags", () => {
    expect(filterAccounts(list, { ...EMPTY_FILTERS, query: "faker" }).map((a) => a.id)).toEqual(["1"]);
    expect(filterAccounts(list, { ...EMPTY_FILTERS, query: "alt" }).map((a) => a.id)).toEqual(["2"]);
    expect(filterAccounts(list, { ...EMPTY_FILTERS, query: "smurf" }).map((a) => a.id)).toEqual(["2"]);
  });

  it("filters by tier across both queues, region and tag", () => {
    expect(filterAccounts(list, { ...EMPTY_FILTERS, tier: "Platinum" }).map((a) => a.id)).toEqual(["2"]);
    expect(filterAccounts(list, { ...EMPTY_FILTERS, region: "KR" }).map((a) => a.id)).toEqual(["1"]);
    expect(filterAccounts(list, { ...EMPTY_FILTERS, tag: "main" }).map((a) => a.id)).toEqual(["1"]);
  });

  it("reports active filters and collects tags", () => {
    expect(hasActiveFilters(EMPTY_FILTERS)).toBe(false);
    expect(hasActiveFilters({ ...EMPTY_FILTERS, region: "KR" })).toBe(true);
    expect(collectTags(list)).toEqual(["Main", "Smurf"]);
  });
});
