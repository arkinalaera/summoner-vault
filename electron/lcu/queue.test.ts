import { describe, expect, it } from "vitest";
import { OFFERED_QUEUE_IDS, QUEUE_LABELS, availableQueues, ensureQueueLobby, playAgain, queueNeedsPositions, searchState, setPositionPreferences, startMatchmaking, stopMatchmaking } from "./queue.cjs";

/**
 * The queue writes are the second place the app changes something in the League client
 * (after the custom lobby), so every request body and path is asserted, and the client's
 * own refusal message must survive untouched.
 */

interface Call {
  method?: string;
  path: string;
  body?: unknown;
}

function fakeConnection(responses: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  const answer = (options: Call) => {
    const key = `${(options.method || "GET").toUpperCase()} ${options.path}`;
    if (key in responses) {
      const value = responses[key];
      if (value instanceof Error) throw value;
      return value;
    }
    return {};
  };
  return {
    calls,
    isConnected: () => true,
    restricted: false,
    async request(options: Call) {
      calls.push(options);
      return answer(options);
    },
    async requestOrNull(options: Call) {
      calls.push(options);
      try {
        return answer(options);
      } catch {
        return null;
      }
    },
  };
}

function clientError(message: string, status = 400) {
  return Object.assign(new Error(message), { status, body: { message, errorCode: "RPC_ERROR" } });
}

describe("ensureQueueLobby", () => {
  it("opens the lobby of the queue when there is none", async () => {
    const connection = fakeConnection({ "GET /lol-lobby/v2/lobby": clientError("Not found", 404) });
    const result = await ensureQueueLobby(connection, 420);
    expect(result.created).toBe(true);
    const post = connection.calls.find((c) => c.method === "POST");
    expect(post?.path).toBe("/lol-lobby/v2/lobby");
    expect(post?.body).toEqual({ queueId: 420 });
  });

  it("keeps a lobby that is already the requested queue", async () => {
    const connection = fakeConnection({ "GET /lol-lobby/v2/lobby": { gameConfig: { queueId: 420, isCustom: false } } });
    const result = await ensureQueueLobby(connection, 420);
    expect(result.created).toBe(false);
    expect(connection.calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("replaces a lobby of another queue or a custom one", async () => {
    const other = fakeConnection({ "GET /lol-lobby/v2/lobby": { gameConfig: { queueId: 440, isCustom: false } } });
    expect((await ensureQueueLobby(other, 420)).created).toBe(true);
    const custom = fakeConnection({ "GET /lol-lobby/v2/lobby": { gameConfig: { queueId: 420, isCustom: true } } });
    expect((await ensureQueueLobby(custom, 420)).created).toBe(true);
  });

  it("passes the client's refusal on with its own words", async () => {
    const connection = fakeConnection({ "GET /lol-lobby/v2/lobby": clientError("Not found", 404), "POST /lol-lobby/v2/lobby": clientError("RANKED_RESTRICTION: level too low") });
    await expect(ensureQueueLobby(connection, 420)).rejects.toThrow(/level too low/);
  });

  it("refuses queues it does not know", async () => {
    await expect(ensureQueueLobby(fakeConnection(), 0)).rejects.toThrow(/queue/i);
  });
});

describe("setPositionPreferences", () => {
  it("sends both preferences the way the client names them", async () => {
    const connection = fakeConnection();
    await setPositionPreferences(connection, { primary: "middle", secondary: "top" });
    const [call] = connection.calls;
    expect(call.method).toBe("PUT");
    expect(call.path).toBe("/lol-lobby/v2/lobby/members/localMember/position-preferences");
    expect(call.body).toEqual({ firstPreference: "MIDDLE", secondPreference: "TOP" });
  });

  it("defaults the second role and rejects unknown ones", async () => {
    const connection = fakeConnection();
    await setPositionPreferences(connection, { primary: "FILL" });
    expect(connection.calls[0].body).toEqual({ firstPreference: "FILL", secondPreference: "UNSELECTED" });
    await expect(setPositionPreferences(fakeConnection(), { primary: "GOALKEEPER" })).rejects.toThrow(/role/i);
  });
});

describe("matchmaking and play again", () => {
  it("starts and stops the search on the lobby's matchmaking endpoint", async () => {
    const connection = fakeConnection();
    await startMatchmaking(connection);
    await stopMatchmaking(connection);
    expect(connection.calls.map((c) => `${c.method} ${c.path}`)).toEqual(["POST /lol-lobby/v2/lobby/matchmaking/search", "DELETE /lol-lobby/v2/lobby/matchmaking/search"]);
  });

  it("asks to play again", async () => {
    const connection = fakeConnection();
    await playAgain(connection);
    expect(connection.calls[0]).toMatchObject({ method: "POST", path: "/lol-lobby/v2/play-again" });
  });

  it("reads the search state and its error messages", async () => {
    const connection = fakeConnection({
      "GET /lol-lobby/v2/lobby/matchmaking/search-state": { searchState: "Error", errors: [{ message: "Queue dodge penalty", penaltyTimeRemaining: 300 }] },
    });
    const state = await searchState(connection);
    expect(state).toEqual({ state: "Error", errors: ["Queue dodge penalty"] });
    expect(await searchState(fakeConnection({ "GET /lol-lobby/v2/lobby/matchmaking/search-state": clientError("Not found", 404) }))).toEqual({ state: "", errors: [] });
  });
});

describe("availableQueues", () => {
  const clientQueues = [
    { id: 420, name: "Classée Solo/Duo", queueAvailability: "Available", isCustom: false, showPositionSelector: true },
    { id: 440, name: "Classée Flexible", queueAvailability: "Available", isCustom: false, showPositionSelector: true },
    { id: 450, name: "ARAM", queueAvailability: "Available", isCustom: false, showPositionSelector: false },
    { id: 430, name: "Aveugle", queueAvailability: "PlatformDisabled", isCustom: false, showPositionSelector: false },
    { id: 490, name: "Quickplay", queueAvailability: "Available", isCustom: false },
    { id: 3130, name: "Tournament draft", queueAvailability: "Available", isCustom: true },
  ];

  it("offers the known queues in a fixed order, with the client's labels and availability", async () => {
    const connection = fakeConnection({ "GET /lol-game-queues/v1/queues": clientQueues });
    const queues = await availableQueues(connection);
    expect(queues.map((q) => q.queueId)).toEqual([420, 440, 430, 450]);
    expect(queues[0]).toEqual({ queueId: 420, label: "Classée Solo/Duo", available: true, needsPositions: true });
    expect(queues[2]).toMatchObject({ queueId: 430, available: false });
    expect(queues.find((q) => q.queueId === 450)?.needsPositions).toBe(false);
  });

  it("falls back to its own labels when the client lists nothing", async () => {
    const queues = await availableQueues(fakeConnection({ "GET /lol-game-queues/v1/queues": clientError("Not found", 404) }));
    expect(queues.map((q) => q.queueId)).toEqual(OFFERED_QUEUE_IDS);
    expect(queues[0].label).toBe(QUEUE_LABELS[420]);
    expect(queues.every((q) => q.available === true)).toBe(true);
  });

  it("knows which queues ask for roles", () => {
    expect(queueNeedsPositions(420)).toBe(true);
    expect(queueNeedsPositions(400)).toBe(true);
    expect(queueNeedsPositions(450)).toBe(false);
    expect(queueNeedsPositions(450, { showPositionSelector: true })).toBe(true);
  });
});
