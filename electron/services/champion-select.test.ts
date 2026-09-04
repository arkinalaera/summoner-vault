import { describe, expect, it } from "vitest";
import { ChampionSelectService } from "./champion-select.cjs";

/**
 * The auto pick & ban loop against a recorded connection: what it patches, in which order,
 * and how it falls back when the first choice is banned or not pickable.
 */

interface Call {
  method?: string;
  path: string;
  body?: Record<string, unknown>;
}

function session(overrides: Record<string, unknown> = {}) {
  return {
    localPlayerCellId: 2,
    timer: { phase: "BAN_PICK", adjustedTimeLeftInPhase: 20000, internalNowInEpochMs: 1000 },
    myTeam: [
      { cellId: 0, championId: 75, championPickIntent: 0, assignedPosition: "top" },
      { cellId: 1, championId: 0, championPickIntent: 64, assignedPosition: "jungle" },
      { cellId: 2, championId: 0, championPickIntent: 0, assignedPosition: "middle" },
      { cellId: 3, championId: 0, championPickIntent: 0, assignedPosition: "bottom" },
      { cellId: 4, championId: 0, championPickIntent: 0, assignedPosition: "utility" },
    ],
    theirTeam: [],
    bans: { myTeamBans: [157], theirTeamBans: [] },
    actions: [[{ id: 12, actorCellId: 2, championId: 0, type: "pick", completed: false, isInProgress: true }]],
    ...overrides,
  };
}

function fakeConnection(state: { session: ReturnType<typeof session> | null; pickable?: number[] | null; bannable?: number[] | null }) {
  const calls: Call[] = [];
  const respond = (options: Call) => {
    const method = (options.method || "GET").toUpperCase();
    if (method === "GET" && options.path === "/lol-champ-select/v1/session") return state.session;
    if (method === "GET" && options.path === "/lol-champ-select/v1/pickable-champion-ids") {
      if (state.pickable === null || state.pickable === undefined) throw Object.assign(new Error("Not found"), { status: 404 });
      return state.pickable;
    }
    if (method === "GET" && options.path === "/lol-champ-select/v1/bannable-champion-ids") {
      if (state.bannable === null || state.bannable === undefined) throw Object.assign(new Error("Not found"), { status: 404 });
      return state.bannable;
    }
    const patched = /^\/lol-champ-select\/v1\/session\/actions\/(\d+)$/.exec(options.path);
    if (method === "PATCH" && patched && state.session) {
      // The client applies the champion to the action, which the loop re-reads before locking
      for (const group of state.session.actions as { id: number; championId: number; completed: boolean }[][]) {
        for (const action of group) {
          if (action.id === Number(patched[1])) {
            action.championId = Number(options.body?.championId ?? action.championId);
            if (options.body?.completed) action.completed = true;
          }
        }
      }
    }
    return {};
  };
  return {
    calls,
    isConnected: () => true,
    restricted: false,
    subscribe: () => () => {},
    async request(options: Call) {
      calls.push(options);
      return respond(options);
    },
    async requestOrNull(options: Call) {
      calls.push(options);
      try {
        return respond(options);
      } catch {
        return null;
      }
    },
  };
}

function service(state: Parameters<typeof fakeConnection>[0], settings: Record<string, unknown>) {
  const connection = fakeConnection(state);
  const statuses: unknown[] = [];
  const svc = new ChampionSelectService((s: unknown) => statuses.push(s), connection, { isInChampSelect: () => true, settleMs: 0 });
  svc.setAutoPickBanSettings(settings);
  const writes = () => connection.calls.filter((c) => c.method && c.method !== "GET").map((c) => `${c.method} ${c.path} ${JSON.stringify(c.body ?? {})}`);
  return { svc, connection, statuses, writes };
}

describe("ChampionSelectService", () => {
  it("picks the first pickable champion of the assigned role, declares it, then locks it", async () => {
    const { svc, writes } = service({ session: session(), pickable: [103, 134] }, { enabled: true, picks: { MIDDLE: [157, 103, 134] }, bans: [] });
    await svc.tick();
    expect(writes()).toEqual([
      'PATCH /lol-champ-select/v1/session/my-selection {"championId":103}',
      'PATCH /lol-champ-select/v1/session/actions/12 {"championId":103}',
      'PATCH /lol-champ-select/v1/session/actions/12 {"championId":103,"completed":true}',
    ]);
  });

  it("bans the first bannable champion no ally declared", async () => {
    const s = session({ actions: [[{ id: 7, actorCellId: 2, championId: 0, type: "ban", completed: false, isInProgress: true }]] });
    const { svc, writes } = service({ session: s, bannable: [64, 350, 11] }, { enabled: true, picks: {}, bans: [64, 350] });
    await svc.tick();
    expect(writes()).toEqual(['PATCH /lol-champ-select/v1/session/actions/7 {"championId":350}', "POST /lol-champ-select/v1/session/actions/7/complete {}"]);
  });

  it("falls back on the session's bans when the client does not list pickable champions", async () => {
    const { svc, writes } = service({ session: session(), pickable: null }, { enabled: true, picks: { DEFAULT: [157, 238] }, bans: [] });
    await svc.tick();
    expect(writes()[0]).toBe('PATCH /lol-champ-select/v1/session/my-selection {"championId":238}');
  });

  it("does nothing when no candidate is left, and nothing when disabled", async () => {
    const empty = service({ session: session(), pickable: [] }, { enabled: true, picks: { MIDDLE: [157] }, bans: [] });
    await empty.svc.tick();
    expect(empty.writes()).toEqual([]);
    const off = service({ session: session(), pickable: [103] }, { enabled: false, picks: { MIDDLE: [103] }, bans: [] });
    await off.svc.tick();
    expect(off.writes()).toEqual([]);
  });

  it("accepts the first version's settings and reports both shapes", () => {
    const { svc } = service({ session: null }, { enabled: true, pickChampionId: 103, banChampionId: 238 });
    const settings = svc.getAutoPickBanSettings();
    expect(settings.enabled).toBe(true);
    expect(settings.picks.DEFAULT).toEqual([103]);
    expect(settings.bans).toEqual([238]);
    expect(settings.pickChampionId).toBe(103);
    expect(settings.banChampionId).toBe(238);
  });
});
