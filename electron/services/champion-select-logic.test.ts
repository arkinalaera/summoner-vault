import { describe, expect, it } from "vitest";
import { PICK_KEYS, chooseBan, choosePick, legacyFields, normalizeSettings, positionOf } from "./champion-select-logic.cjs";

/** A champ select session the way the client reports it, seen from cell 2 (mid). */
function session(overrides: Record<string, unknown> = {}) {
  return {
    localPlayerCellId: 2,
    timer: { phase: "BAN_PICK" },
    myTeam: [
      { cellId: 0, championId: 75, championPickIntent: 0, assignedPosition: "top" },
      { cellId: 1, championId: 0, championPickIntent: 64, assignedPosition: "jungle" },
      { cellId: 2, championId: 0, championPickIntent: 0, assignedPosition: "middle" },
      { cellId: 3, championId: 0, championPickIntent: 0, assignedPosition: "bottom" },
      { cellId: 4, championId: 0, championPickIntent: 0, assignedPosition: "utility" },
    ],
    theirTeam: [{ cellId: 5, championId: 238 }],
    bans: { myTeamBans: [157], theirTeamBans: [11] },
    ...overrides,
  };
}

const settings = normalizeSettings({ enabled: true, picks: { DEFAULT: [103, 238], MIDDLE: [157, 103, 134], TOP: [75, 86] }, bans: [64, 11, 350] });

describe("normalizeSettings", () => {
  it("migrates the single pick and ban of the first version", () => {
    const out = normalizeSettings({ enabled: true, pickChampionId: 103, banChampionId: 238 });
    expect(out.enabled).toBe(true);
    expect(out.picks.DEFAULT).toEqual([103]);
    expect(out.picks.MIDDLE).toEqual([]);
    expect(out.bans).toEqual([238]);
  });

  it("keeps lists, drops duplicates and invalid ids, and has every role", () => {
    const out = normalizeSettings({ enabled: false, picks: { MIDDLE: [103, 103, 0, -4, "x", 238] }, bans: [11, 11] });
    expect(out.enabled).toBe(false);
    expect(out.picks.MIDDLE).toEqual([103, 238]);
    expect(out.bans).toEqual([11]);
    expect(Object.keys(out.picks)).toEqual(PICK_KEYS);
    expect(normalizeSettings(null).picks.DEFAULT).toEqual([]);
  });

  it("prefers the lists when both shapes are present and exposes the legacy fields", () => {
    const out = normalizeSettings({ enabled: true, pickChampionId: 1, banChampionId: 2, picks: { DEFAULT: [103] }, bans: [238] });
    expect(out.picks.DEFAULT).toEqual([103]);
    expect(legacyFields(out)).toEqual({ pickChampionId: 103, banChampionId: 238 });
    expect(legacyFields(normalizeSettings(null))).toEqual({ pickChampionId: null, banChampionId: null });
  });
});

describe("choosePick", () => {
  it("uses the list of the assigned role, in order, skipping what is banned or taken", () => {
    // 157 is banned by my team, 103 is next
    expect(choosePick({ session: session(), settings })).toBe(103);
  });

  it("only picks champions the client says are pickable", () => {
    expect(choosePick({ session: session(), settings, pickable: [134] })).toBe(134);
    expect(choosePick({ session: session(), settings, pickable: [] })).toBeNull();
  });

  it("falls back to the default list when the role has none or there is no role", () => {
    const bot = session({ localPlayerCellId: 3 });
    expect(choosePick({ session: bot, settings })).toBe(103);
    const aram = session({ myTeam: [{ cellId: 2, championId: 0, championPickIntent: 0, assignedPosition: "" }] });
    expect(choosePick({ session: aram, settings })).toBe(103);
  });

  it("skips a champion a teammate already locked", () => {
    const top = session({ localPlayerCellId: 0, bans: { myTeamBans: [], theirTeamBans: [] }, myTeam: [{ cellId: 0, championId: 0, assignedPosition: "top" }, { cellId: 1, championId: 75, assignedPosition: "jungle" }] });
    expect(choosePick({ session: top, settings })).toBe(86);
  });

  it("returns null when every candidate is gone", () => {
    const empty = normalizeSettings({ enabled: true, picks: { DEFAULT: [] }, bans: [] });
    expect(choosePick({ session: session(), settings: empty })).toBeNull();
  });
});

describe("chooseBan", () => {
  it("skips the champion an ally declared, then what is already banned", () => {
    // 64 is the jungler's intent, 11 is banned by them, 350 is free
    expect(chooseBan({ session: session(), settings })).toBe(350);
  });

  it("only bans what the client lists as bannable", () => {
    expect(chooseBan({ session: session(), settings, bannable: [64, 11] })).toBeNull();
    expect(chooseBan({ session: session(), settings, bannable: [350, 11] })).toBe(350);
  });
});

describe("positionOf", () => {
  it("reads the local cell's role in upper case, empty without one", () => {
    expect(positionOf(session())).toBe("MIDDLE");
    expect(positionOf(session({ localPlayerCellId: 9 }))).toBe("");
    expect(positionOf(null)).toBe("");
  });
});
