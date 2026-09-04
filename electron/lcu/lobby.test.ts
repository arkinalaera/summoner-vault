import { describe, expect, it } from "vitest";
import { CUSTOM_MAP_ID, DEFAULT_QUEUE_ID, SPECTATOR_POLICIES, announceTeams, availableGameModes, createCustomLobby, inviteToLobby, leaveLobby, startChampSelect } from "./lobby.cjs";

/**
 * The lobby writes are the only place Summoner Vault changes something in the League
 * client, so what goes out on the wire is asserted field by field.
 */

interface Call {
  method?: string;
  path: string;
  body?: unknown;
}

interface CreateLobbyBody {
  queueId: number;
  customGameLobby: {
    lobbyName: string;
    lobbyPassword: string;
    configuration: Record<string, unknown>;
    teamOne: unknown[];
    teamTwo: unknown[];
  };
}

interface GameMode {
  queueId: number;
  label: string;
  mapId: number;
  gameMode: string;
}

/** A connection that records what was asked of it and replays canned answers. */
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

describe("createCustomLobby", () => {
  it("asks for the chosen custom queue, not queue zero", async () => {
    const connection = fakeConnection();

    await createCustomLobby(connection, { name: "Friday night", password: "1234", queueId: 3130, spectatorPolicy: "AllAllowed" });

    const [call] = connection.calls;
    expect(call.method).toBe("POST");
    expect(call.path).toBe("/lol-lobby/v2/lobby");
    const body = call.body as CreateLobbyBody;
    // queueId 0 is not a lobby the client can create — it answers RPC_ERROR / INVALID_LOBBY.
    expect(body.queueId).toBe(3130);
  });

  it("describes a five-a-side Summoner's Rift game", async () => {
    const connection = fakeConnection();

    await createCustomLobby(connection, { name: "Friday night", password: "1234", queueId: 3130, spectatorPolicy: "AllAllowed" });

    const body = connection.calls[0].body as CreateLobbyBody;
    expect(body.customGameLobby.lobbyName).toBe("Friday night");
    expect(body.customGameLobby.lobbyPassword).toBe("1234");
    expect(body.customGameLobby.configuration).toMatchObject({
      mapId: CUSTOM_MAP_ID,
      gameMode: "CLASSIC",
      mutators: { id: 3130 },
      spectatorPolicy: "AllAllowed",
      teamSize: 5,
      maxPlayerCount: 10,
    });
  });

  it("starts with both sides empty so players pick their own", async () => {
    const connection = fakeConnection();

    await createCustomLobby(connection, { name: "Scrim", password: "", queueId: 3130, spectatorPolicy: "AllAllowed" });

    const body = connection.calls[0].body as CreateLobbyBody;
    expect(body.customGameLobby.teamOne).toEqual([]);
    expect(body.customGameLobby.teamTwo).toEqual([]);
  });

  it("returns the lobby the client answered with, normalized", async () => {
    const connection = fakeConnection({
      "POST /lol-lobby/v2/lobby": {
        partyId: "party-1",
        gameConfig: { queueId: 3130, isCustom: true, mapId: 11, gameMode: "CLASSIC", customLobbyName: "Scrim", maxTeamSize: 5 },
        members: [],
      },
    });

    const lobby = await createCustomLobby(connection, { name: "Scrim", password: "", queueId: 3130, spectatorPolicy: "AllAllowed" });

    expect(lobby.partyId).toBe("party-1");
    expect(lobby.isCustom).toBe(true);
    expect(lobby.customName).toBe("Scrim");
  });

  it("refuses a lobby with no name rather than letting the client reject it", async () => {
    const connection = fakeConnection();

    await expect(createCustomLobby(connection, { name: "  ", password: "", queueId: 3130, spectatorPolicy: "AllAllowed" })).rejects.toThrow(/name/i);
    expect(connection.calls).toHaveLength(0);
  });

  it("refuses a spectator policy the client does not know", async () => {
    const connection = fakeConnection();

    await expect(createCustomLobby(connection, { name: "Scrim", password: "", queueId: 3130, spectatorPolicy: "Whatever" })).rejects.toThrow(/spectator/i);
    expect(connection.calls).toHaveLength(0);
  });

  it("refuses a queue that is not a number", async () => {
    const connection = fakeConnection();

    await expect(createCustomLobby(connection, { name: "Scrim", password: "", queueId: Number.NaN, spectatorPolicy: "AllAllowed" })).rejects.toThrow(/game mode/i);
  });

  it("falls back to the tournament draft queue when none is given", async () => {
    const connection = fakeConnection();

    await createCustomLobby(connection, { name: "Scrim", password: "", spectatorPolicy: "AllAllowed" });

    expect((connection.calls[0].body as CreateLobbyBody).queueId).toBe(DEFAULT_QUEUE_ID);
  });
});

describe("inviteToLobby", () => {
  it("sends every invitation in one request", async () => {
    const connection = fakeConnection();

    await inviteToLobby(connection, [{ toSummonerId: 1 }, { toPuuid: "abc" }]);

    expect(connection.calls).toHaveLength(1);
    expect(connection.calls[0].method).toBe("POST");
    expect(connection.calls[0].path).toBe("/lol-lobby/v2/lobby/invitations");
    expect(connection.calls[0].body).toEqual([{ toSummonerId: 1 }, { toPuuid: "abc" }]);
  });

  it("drops entries that address nobody", async () => {
    const connection = fakeConnection();

    await inviteToLobby(connection, [{ toSummonerId: 1 }, {} as never, { toPuuid: "" } as never]);

    expect(connection.calls[0].body).toEqual([{ toSummonerId: 1 }]);
  });

  it("does not call the client when there is nobody to invite", async () => {
    const connection = fakeConnection();

    const result = await inviteToLobby(connection, []);

    expect(connection.calls).toHaveLength(0);
    expect(result).toEqual({ invited: 0 });
  });

  it("reports how many invitations went out", async () => {
    const connection = fakeConnection();

    const result = await inviteToLobby(connection, [{ toSummonerId: 1 }, { toSummonerId: 2 }]);

    expect(result).toEqual({ invited: 2 });
  });
});

describe("announceTeams", () => {
  const conversations = [
    { id: "friend@eu1.pvp.net", type: "chat" },
    { id: "game@lol-pre-game.eu1.pvp.net", type: "customGame" },
  ];

  it("posts the team sheet into the custom game conversation", async () => {
    const connection = fakeConnection({ "GET /lol-chat/v1/conversations": conversations });

    await announceTeams(connection, "BLUE 28 · RED 27");

    const post = connection.calls.find((c) => c.method === "POST")!;
    expect(post.path).toBe("/lol-chat/v1/conversations/game%40lol-pre-game.eu1.pvp.net/messages");
    expect(post.body).toEqual({ body: "BLUE 28 · RED 27", type: "chat" });
  });

  it("waits for the lobby chat, which the client only opens once the lobby is live", async () => {
    // The room does not exist the moment the lobby is created; it shows up a little later.
    let reads = 0;
    const connection = fakeConnection();
    const inner = connection.requestOrNull.bind(connection);
    connection.requestOrNull = async (options: Call) => {
      if (options.path === "/lol-chat/v1/conversations") {
        connection.calls.push(options);
        reads += 1;
        return reads < 3 ? [conversations[0]] : conversations;
      }
      return inner(options);
    };

    await announceTeams(connection, "teams", { attempts: 5, delayMs: 1 });

    expect(reads).toBe(3);
    expect(connection.calls.some((c) => c.method === "POST")).toBe(true);
  });

  it("gives up with an actionable message when the room never opens", async () => {
    const connection = fakeConnection({ "GET /lol-chat/v1/conversations": [conversations[0]] });

    await expect(announceTeams(connection, "teams", { attempts: 2, delayMs: 1 })).rejects.toThrow(/lobby chat/i);
    expect(connection.calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("refuses to post an empty message", async () => {
    const connection = fakeConnection({ "GET /lol-chat/v1/conversations": conversations });

    await expect(announceTeams(connection, "   ")).rejects.toThrow(/empty/i);
    expect(connection.calls).toHaveLength(0);
  });
});

describe("startChampSelect", () => {
  it("asks the client to start the custom game's champion select", async () => {
    const connection = fakeConnection();

    await startChampSelect(connection);

    expect(connection.calls).toEqual([{ method: "POST", path: "/lol-lobby/v1/lobby/custom/start-champ-select" }]);
  });
});

describe("leaveLobby", () => {
  it("deletes the current lobby", async () => {
    const connection = fakeConnection();

    await leaveLobby(connection);

    expect(connection.calls).toEqual([{ method: "DELETE", path: "/lol-lobby/v2/lobby" }]);
  });
});

describe("availableGameModes", () => {
  const queues = [
    { id: 3100, isCustom: true, mapId: 11, gameMode: "CLASSIC", queueAvailability: "Available", name: "Summoner's Rift (blind)" },
    { id: 3130, isCustom: true, mapId: 11, gameMode: "CLASSIC", queueAvailability: "Available", name: "Summoner's Rift (tournament draft)" },
    { id: 3161, isCustom: true, mapId: 11, gameMode: "CLASSIC", queueAvailability: "PlatformDisabled", name: "" },
    { id: 3140, isCustom: true, mapId: 11, gameMode: "PRACTICETOOL", queueAvailability: "Available", name: "Practice tool" },
    { id: 3200, isCustom: true, mapId: 12, gameMode: "ARAM", queueAvailability: "Available", name: "Howling Abyss" },
    { id: 400, isCustom: false, mapId: 11, gameMode: "CLASSIC", queueAvailability: "Available", name: "Draft pick" },
  ];

  it("only offers playable Summoner's Rift custom queues", async () => {
    const connection = fakeConnection({ "GET /lol-game-queues/v1/queues": queues });

    const modes: GameMode[] = await availableGameModes(connection);

    // 3161 is disabled, 3140 is the practice tool, 3200 is ARAM, 400 is not a custom.
    expect(modes.map((m) => m.queueId)).toEqual([3100, 3130]);
  });

  it("uses the name the client gives, which is already localised", async () => {
    const connection = fakeConnection({ "GET /lol-game-queues/v1/queues": queues });

    const modes: GameMode[] = await availableGameModes(connection);

    expect(modes.find((m) => m.queueId === 3130)!.label).toBe("Summoner's Rift (tournament draft)");
  });

  it("labels a queue the client did not name", async () => {
    const connection = fakeConnection({
      "GET /lol-game-queues/v1/queues": [{ id: 3110, isCustom: true, mapId: 11, gameMode: "CLASSIC", queueAvailability: "Available", name: "" }],
    });

    const modes: GameMode[] = await availableGameModes(connection);

    expect(modes[0].label).toBe("Draft pick");
  });

  it("shows an unknown, unnamed queue under its number instead of hiding it", async () => {
    const connection = fakeConnection({
      "GET /lol-game-queues/v1/queues": [{ id: 9999, isCustom: true, mapId: 11, gameMode: "CLASSIC", queueAvailability: "Available", name: "" }],
    });

    const modes: GameMode[] = await availableGameModes(connection);

    expect(modes).toHaveLength(1);
    expect(modes[0].label).toContain("9999");
  });

  it("returns nothing when the client has no answer", async () => {
    const connection = fakeConnection({ "GET /lol-game-queues/v1/queues": null });

    expect(await availableGameModes(connection)).toEqual([]);
  });
});

describe("SPECTATOR_POLICIES", () => {
  it("matches what the client accepts", () => {
    expect(SPECTATOR_POLICIES).toEqual(["AllAllowed", "LobbyAllowed", "FriendsAllowed", "NotAllowed"]);
  });
});
