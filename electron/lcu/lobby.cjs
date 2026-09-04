/**
 * Custom game lobby operations — the only place the app writes to the League client.
 *
 * Every function takes the shared connection and does one thing: create the lobby,
 * invite, post the team sheet, start champion select, leave. Arguments are validated here
 * rather than left to the client, so a bad call fails with a sentence the user can act on.
 *
 * Riot exposes no way to move another player between teams (checked against the client's
 * own 1 468-endpoint schema), so the lobby is created with both sides empty and the
 * players place themselves.
 */
const { LcuError } = require("./transport.cjs");
const { lobbySummary } = require("./normalize.cjs");

/** Summoner's Rift. Custom games on other maps are out of scope. */
const CUSTOM_MAP_ID = 11;
const CUSTOM_GAME_MODE = "CLASSIC";
const TEAM_SIZE = 5;

/** Offered by `GET /lol-game-queues/v1/custom`, most permissive first. */
const SPECTATOR_POLICIES = ["AllAllowed", "LobbyAllowed", "FriendsAllowed", "NotAllowed"];

/**
 * Custom games are ordinary queues: each pick mode has its own queue id, and creating the
 * lobby means asking for that queue. `queueId: 0` is not a lobby the client can create —
 * it answers 500 RPC_ERROR / INVALID_LOBBY, which is what this used to send.
 *
 * The client names these queues itself, already localised, so these labels are only a
 * fallback for a queue it leaves unnamed.
 */
const QUEUE_LABELS = {
  3100: "Blind pick",
  3110: "Draft pick",
  3120: "All random",
  3130: "Tournament draft",
};

/** Draft with bans — what organised customs use. */
const DEFAULT_QUEUE_ID = 3130;

const MAX_CHAT_MESSAGE = 1000;

function bad(message) {
  return new LcuError(message, { code: "BAD_REQUEST" });
}

// ---------------------------------------------------------------- create

/**
 * Creates a 5v5 Summoner's Rift custom lobby, replacing whatever lobby is open.
 * The caller is responsible for confirming that replacement with the user.
 */
async function createCustomLobby(connection, { name, password, queueId = DEFAULT_QUEUE_ID, spectatorPolicy } = {}) {
  const lobbyName = String(name ?? "").trim();
  if (!lobbyName) throw bad("The lobby needs a name.");
  const queue = Number(queueId);
  if (!Number.isFinite(queue)) throw bad("Choose a game mode for the custom game.");
  const policy = String(spectatorPolicy || "AllAllowed");
  if (!SPECTATOR_POLICIES.includes(policy)) throw bad(`Unknown spectator policy "${policy}".`);

  const raw = await connection.request({
    method: "POST",
    path: "/lol-lobby/v2/lobby",
    body: {
      queueId: queue,
      customGameLobby: {
        lobbyName,
        lobbyPassword: String(password ?? ""),
        configuration: {
          mapId: CUSTOM_MAP_ID,
          gameMode: CUSTOM_GAME_MODE,
          mutators: { id: queue },
          spectatorPolicy: policy,
          teamSize: TEAM_SIZE,
          maxPlayerCount: TEAM_SIZE * 2,
        },
        // Left empty on purpose: the client only lets a player choose their own side.
        teamOne: [],
        teamTwo: [],
      },
    },
    timeout: 15000,
  });

  return lobbySummary(raw);
}

// ---------------------------------------------------------------- invite

/** Invitations addressed to nobody would make the client reject the whole batch. */
function usableInvitation(invitation) {
  if (!invitation || typeof invitation !== "object") return null;
  if (typeof invitation.toSummonerId === "number" && Number.isFinite(invitation.toSummonerId)) {
    return { toSummonerId: invitation.toSummonerId };
  }
  const puuid = String(invitation.toPuuid || "").trim();
  return puuid ? { toPuuid: puuid } : null;
}

/** Sends every invitation in a single request, the way the client's own UI does. */
async function inviteToLobby(connection, invitations) {
  const body = (Array.isArray(invitations) ? invitations : []).map(usableInvitation).filter(Boolean);
  if (body.length === 0) return { invited: 0 };

  await connection.request({ method: "POST", path: "/lol-lobby/v2/lobby/invitations", body, timeout: 15000 });
  return { invited: body.length };
}

// ---------------------------------------------------------------- announce

/** The lobby's own conversation, which only exists while a custom lobby is open. */
async function customGameConversationId(connection) {
  const conversations = await connection.requestOrNull({ path: "/lol-chat/v1/conversations" });
  if (!Array.isArray(conversations)) return null;
  const match = conversations.find((c) => c && String(c.type) === "customGame");
  return match ? String(match.id || "") : null;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Posts the team sheet in the lobby chat so every player can read their side.
 *
 * The room is not there the instant the lobby is: the client opens it a moment later, and
 * for a lobby nobody has joined yet it may never appear at all. So the conversation is
 * waited for rather than demanded once, and the caller is told plainly when it never came.
 */
async function announceTeams(connection, text, { attempts = 8, delayMs = 1000 } = {}) {
  const body = String(text ?? "").trim();
  if (!body) throw bad("The announcement is empty.");

  let conversationId = null;
  for (let attempt = 0; attempt < Math.max(1, attempts); attempt++) {
    if (attempt > 0) await sleep(delayMs);
    conversationId = await customGameConversationId(connection);
    if (conversationId) break;
  }
  if (!conversationId) {
    throw new LcuError("The lobby chat is not open yet — copy the teams and paste them once players have joined.", { code: "NO_CONVERSATION" });
  }

  await connection.request({
    method: "POST",
    path: `/lol-chat/v1/conversations/${encodeURIComponent(conversationId)}/messages`,
    body: { body: body.slice(0, MAX_CHAT_MESSAGE), type: "chat" },
    timeout: 10000,
  });
  return { posted: true };
}

// ---------------------------------------------------------------- run the game

async function startChampSelect(connection) {
  await connection.request({ method: "POST", path: "/lol-lobby/v1/lobby/custom/start-champ-select" });
  return { started: true };
}

async function leaveLobby(connection) {
  await connection.request({ method: "DELETE", path: "/lol-lobby/v2/lobby" });
  return { left: true };
}

// ---------------------------------------------------------------- modes

/**
 * The Summoner's Rift custom queues the client can actually start right now.
 *
 * Read live from the queue list rather than hard-coded: it carries the client's own
 * localised names and, just as importantly, whether Riot has disabled a queue.
 */
async function availableGameModes(connection) {
  const queues = await connection.requestOrNull({ path: "/lol-game-queues/v1/queues" });
  if (!Array.isArray(queues)) return [];
  return queues
    .filter(
      (q) =>
        q &&
        q.isCustom === true &&
        Number(q.mapId) === CUSTOM_MAP_ID &&
        String(q.gameMode) === CUSTOM_GAME_MODE &&
        String(q.queueAvailability) === "Available" &&
        Number.isFinite(Number(q.id)),
    )
    .map((q) => {
      const queueId = Number(q.id);
      return {
        queueId,
        label: String(q.name || "").trim() || QUEUE_LABELS[queueId] || `Queue ${queueId}`,
        mapId: CUSTOM_MAP_ID,
        gameMode: CUSTOM_GAME_MODE,
      };
    });
}

module.exports = {
  CUSTOM_MAP_ID,
  CUSTOM_GAME_MODE,
  DEFAULT_QUEUE_ID,
  QUEUE_LABELS,
  SPECTATOR_POLICIES,
  announceTeams,
  availableGameModes,
  createCustomLobby,
  inviteToLobby,
  leaveLobby,
  startChampSelect,
};
