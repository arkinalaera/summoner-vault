import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { AutopilotService, DEFAULT_AUTOPILOT_SETTINGS } from "./autopilot.cjs";

/**
 * The autopilot is a state machine over the gameflow phases. It is driven here with a fake
 * connection (recording requests), a fake activity watcher (emitting phases) and fake
 * timers, so every transition is asserted without a client.
 */

interface Call {
  method?: string;
  path: string;
  body?: unknown;
}

function fakeConnection(responses: Record<string, unknown> = {}) {
  const emitter = new EventEmitter() as EventEmitter & { calls: Call[]; connected: boolean; restricted: boolean; isConnected: () => boolean; request: (o: Call) => Promise<unknown>; requestOrNull: (o: Call) => Promise<unknown> };
  emitter.calls = [];
  emitter.connected = true;
  emitter.restricted = false;
  emitter.isConnected = () => emitter.connected;
  const answer = (options: Call) => {
    const key = `${(options.method || "GET").toUpperCase()} ${options.path}`;
    if (key in responses) {
      const value = responses[key];
      if (value instanceof Error) throw value;
      return value;
    }
    if (key === "GET /lol-lobby/v2/lobby") throw Object.assign(new Error("Not found"), { status: 404 });
    return {};
  };
  emitter.request = async (options: Call) => {
    emitter.calls.push(options);
    return answer(options);
  };
  emitter.requestOrNull = async (options: Call) => {
    emitter.calls.push(options);
    try {
      return answer(options);
    } catch {
      return null;
    }
  };
  return emitter;
}

function fakeActivity() {
  const emitter = new EventEmitter() as EventEmitter & { phase: string; gameId: number; get: () => { phase: string; gameflow: { gameId: number } | null }; go: (phase: string, gameId?: number) => void };
  emitter.phase = "None";
  emitter.gameId = 0;
  emitter.get = () => ({ phase: emitter.phase, gameflow: emitter.gameId ? { gameId: emitter.gameId } : null });
  emitter.go = (phase: string, gameId?: number) => {
    const from = emitter.phase;
    emitter.phase = phase;
    if (gameId !== undefined) emitter.gameId = gameId;
    emitter.emit("phase", { from, to: phase, gameflow: emitter.get().gameflow });
  };
  return emitter;
}

function fakeTimers() {
  let now = 1_000_000;
  const pending: { at: number; fn: () => void; id: number }[] = [];
  let nextId = 1;
  return {
    now: () => now,
    setTimeout(fn: () => void, ms: number) {
      const id = nextId++;
      pending.push({ at: now + ms, fn, id });
      return id;
    },
    clearTimeout(id: number) {
      const index = pending.findIndex((p) => p.id === id);
      if (index >= 0) pending.splice(index, 1);
    },
    async advance(ms: number) {
      now += ms;
      while (true) {
        const due = pending.filter((p) => p.at <= now).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        pending.splice(pending.indexOf(due), 1);
        due.fn();
        await flush();
      }
    },
    pendingCount: () => pending.length,
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup(settings: Partial<typeof DEFAULT_AUTOPILOT_SETTINGS> = {}, responses: Record<string, unknown> = {}) {
  const connection = fakeConnection(responses);
  const activity = fakeActivity();
  const timers = fakeTimers();
  const statuses: unknown[] = [];
  const service = new AutopilotService(connection, activity, { sendStatus: (s: unknown) => statuses.push(s), timers, log: () => {} });
  service.setSettings({ ...DEFAULT_AUTOPILOT_SETTINGS, ...settings });
  service.start();
  const requests = () => connection.calls.filter((c) => c.method && c.method !== "GET").map((c) => `${c.method} ${c.path}`);
  return { connection, activity, timers, service, statuses, requests };
}

describe("AutopilotService", () => {
  it("opens the lobby, sets the roles and starts the search", async () => {
    const { service, requests, connection } = setup({ queueId: 420, primary: "MIDDLE", secondary: "TOP" });
    const status = await service.startSession();
    expect(requests()).toEqual(["POST /lol-lobby/v2/lobby", "PUT /lol-lobby/v2/lobby/members/localMember/position-preferences", "POST /lol-lobby/v2/lobby/matchmaking/search"]);
    expect(connection.calls.find((c) => c.method === "PUT")?.body).toEqual({ firstPreference: "MIDDLE", secondPreference: "TOP" });
    expect(status).toMatchObject({ active: true, stage: "queue", gamesPlayed: 0, gamesTarget: 1, queueId: 420 });
  });

  it("skips the roles for a queue without them and keeps a lobby already open on that queue", async () => {
    const { service, requests } = setup({ queueId: 450 }, { "GET /lol-lobby/v2/lobby": { gameConfig: { queueId: 450, isCustom: false } } });
    await service.startSession();
    expect(requests()).toEqual(["POST /lol-lobby/v2/lobby/matchmaking/search"]);
  });

  it("counts a game once however many in-game events arrive, and ends the session after the target", async () => {
    const { service, activity, requests } = setup({ queueId: 420, keepPlaying: false });
    await service.startSession();
    activity.go("Matchmaking");
    activity.go("ChampSelect");
    activity.go("InProgress", 7001);
    activity.go("InProgress", 7001);
    expect(service.getStatus()).toMatchObject({ stage: "in-game", gamesPlayed: 1 });
    activity.go("WaitingForStats", 7001);
    activity.go("EndOfGame", 7001);
    await flush();
    expect(service.getStatus()).toMatchObject({ active: false, stage: "done", gamesPlayed: 1, gamesTarget: 1 });
    expect(requests().filter((r) => r.includes("play-again"))).toEqual([]);
  });

  it("plays again after the delay and queues once back in the lobby, until the target", async () => {
    const { service, activity, timers, requests } = setup({ queueId: 420, keepPlaying: true, games: 2, requeueDelayMs: 15000 });
    await service.startSession();
    activity.go("InProgress", 7001);
    activity.go("EndOfGame", 7001);
    await flush();
    expect(service.getStatus()).toMatchObject({ active: true, stage: "post-game", gamesPlayed: 1, gamesTarget: 2 });
    expect(service.getStatus().nextActionAt).toBe(timers.now() + 15000);

    await timers.advance(15000);
    expect(requests().filter((r) => r.includes("play-again"))).toHaveLength(1);
    expect(service.getStatus().stage).toBe("requeue");
    activity.go("Lobby");
    await flush();
    expect(requests().filter((r) => r.endsWith("matchmaking/search"))).toHaveLength(2);
    expect(service.getStatus().stage).toBe("queue");

    activity.go("InProgress", 7002);
    activity.go("EndOfGame", 7002);
    await flush();
    expect(service.getStatus()).toMatchObject({ active: false, stage: "done", gamesPlayed: 2 });
    expect(timers.pendingCount()).toBe(0);
  });

  it("does not schedule the same game twice across the post-game phases", async () => {
    const { service, activity, timers } = setup({ queueId: 420, keepPlaying: true, games: 3 });
    await service.startSession();
    activity.go("InProgress", 7001);
    activity.go("WaitingForStats", 7001);
    activity.go("PreEndOfGame", 7001);
    activity.go("EndOfGame", 7001);
    await flush();
    expect(timers.pendingCount()).toBe(1);
    expect(service.getStatus().gamesPlayed).toBe(1);
  });

  it("leaves the queue when stopped while searching, and only cancels timers otherwise", async () => {
    const { service, activity, requests, timers } = setup({ queueId: 420, keepPlaying: true, games: 3 });
    await service.startSession();
    activity.go("Matchmaking");
    await service.stopSession();
    expect(requests()).toContain("DELETE /lol-lobby/v2/lobby/matchmaking/search");
    expect(service.getStatus()).toMatchObject({ active: false, stage: "idle" });

    await service.startSession();
    activity.go("InProgress", 7005);
    activity.go("EndOfGame", 7005);
    await flush();
    expect(timers.pendingCount()).toBe(1);
    await service.stopSession();
    expect(timers.pendingCount()).toBe(0);
    expect(requests().filter((r) => r.startsWith("DELETE"))).toHaveLength(1);
  });

  it("ends in error when the client goes away", async () => {
    const { service, connection } = setup({ queueId: 420 });
    await service.startSession();
    connection.connected = false;
    connection.emit("state", { state: "disconnected" });
    expect(service.getStatus()).toMatchObject({ active: false, stage: "error" });
    expect(service.getStatus().message).toMatch(/client/i);
  });

  it("reports the client's refusal and stays idle", async () => {
    const { service, statuses } = setup({ queueId: 420 }, { "POST /lol-lobby/v2/lobby": Object.assign(new Error("RANKED_RESTRICTION"), { status: 400, body: { message: "RANKED_RESTRICTION" } }) });
    await expect(service.startSession()).rejects.toThrow(/RANKED_RESTRICTION/);
    expect(service.getStatus()).toMatchObject({ active: false, stage: "error" });
    expect(statuses.length).toBeGreaterThan(0);
  });

  it("refuses to start without a connection and ignores phases when inactive", async () => {
    const { service, connection, activity, requests } = setup({ queueId: 420 });
    connection.connected = false;
    await expect(service.startSession()).rejects.toThrow(/not connected/i);
    connection.connected = true;
    activity.go("InProgress", 1);
    activity.go("EndOfGame", 1);
    await flush();
    expect(requests()).toEqual([]);
    expect(service.getStatus().gamesPlayed).toBe(0);
  });
});
