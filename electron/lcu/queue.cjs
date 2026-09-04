/**
 * Queue operations on the League client — the second family of writes the app makes to it
 * (after the custom lobby): open the lobby of a queue, set the role preferences, start or
 * stop the search, come back to the lobby after a game.
 *
 * Every endpoint below was checked against the client's own schema (`/help?format=Full`)
 * on 2026-09-04. The client's refusal messages (rank restriction, penalty, disabled queue)
 * are passed on as they are: they say exactly why, and the app must not guess.
 */
const { LcuError } = require("./transport.cjs");

/** Fallback labels — the client's own, localised names are preferred when it is running. */
const QUEUE_LABELS = {
  420: "Ranked Solo/Duo",
  440: "Ranked Flex",
  400: "Normal (Draft)",
  480: "Swiftplay",
  430: "Normal (Blind)",
  450: "ARAM",
};

/** In display order. Quickplay (490) needs champions chosen in the lobby and is left out. */
const OFFERED_QUEUE_IDS = [420, 440, 400, 480, 430, 450];

/** Queues whose lobby asks for a primary and a secondary role. */
const QUEUES_WITH_POSITIONS = new Set([400, 420, 440]);

const POSITIONS = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY", "FILL", "UNSELECTED"];

const SEARCH_PATH = "/lol-lobby/v2/lobby/matchmaking/search";

function bad(message) {
  return new LcuError(message, { code: "BAD_REQUEST" });
}

/** The client's own message when it refused something, otherwise the transport's. */
function clientMessage(error) {
  const body = error && typeof error === "object" ? error.body : null;
  const fromBody = body && typeof body === "object" ? body.message || body.errorCode : null;
  return String(fromBody || (error && error.message) || "Unknown error");
}

function refused(what, error) {
  return new LcuError(`${what}: ${clientMessage(error)}`, { code: "REFUSED", status: error && error.status, body: error && error.body });
}

function queueNeedsPositions(queueId, queue) {
  if (queue && typeof queue === "object" && typeof queue.showPositionSelector === "boolean") return queue.showPositionSelector;
  return QUEUES_WITH_POSITIONS.has(Number(queueId));
}

function normalizePosition(value, fallback) {
  const text = String(value ?? "")
    .trim()
    .toUpperCase();
  if (!text) return fallback;
  if (!POSITIONS.includes(text)) throw bad(`Unknown role "${value}".`);
  return text;
}

// ---------------------------------------------------------------- lobby

/**
 * Makes sure the client sits in the lobby of `queueId`: an open lobby of that very queue is
 * kept, anything else (another queue, a custom game, nothing) is replaced.
 */
async function ensureQueueLobby(connection, queueId) {
  const queue = Number(queueId);
  if (!OFFERED_QUEUE_IDS.includes(queue)) throw bad(`Unknown queue "${queueId}": choose one of the offered queues.`);
  const current = await connection.requestOrNull({ path: "/lol-lobby/v2/lobby" });
  const config = current && typeof current === "object" && current.gameConfig && typeof current.gameConfig === "object" ? current.gameConfig : null;
  if (config && !config.isCustom && Number(config.queueId) === queue) return { created: false, lobby: current };
  try {
    const lobby = await connection.request({ method: "POST", path: "/lol-lobby/v2/lobby", body: { queueId: queue }, timeout: 15000 });
    return { created: true, lobby };
  } catch (error) {
    throw refused(`The client refused to open the ${QUEUE_LABELS[queue] || queue} lobby`, error);
  }
}

async function setPositionPreferences(connection, { primary, secondary } = {}) {
  const firstPreference = normalizePosition(primary, "FILL");
  const secondPreference = normalizePosition(secondary, "UNSELECTED");
  try {
    await connection.request({ method: "PUT", path: "/lol-lobby/v2/lobby/members/localMember/position-preferences", body: { firstPreference, secondPreference } });
  } catch (error) {
    throw refused("The client refused the role preferences", error);
  }
  return { firstPreference, secondPreference };
}

// ---------------------------------------------------------------- search

async function startMatchmaking(connection) {
  try {
    await connection.request({ method: "POST", path: SEARCH_PATH, timeout: 15000 });
  } catch (error) {
    throw refused("The client refused to start the queue", error);
  }
  return { searching: true };
}

async function stopMatchmaking(connection) {
  await connection.request({ method: "DELETE", path: SEARCH_PATH });
  return { searching: false };
}

/** Search state and the client's error messages (penalties, restrictions), empty when not searching. */
async function searchState(connection) {
  const raw = await connection.requestOrNull({ path: `${SEARCH_PATH}-state` });
  if (!raw || typeof raw !== "object") return { state: "", errors: [] };
  const errors = (Array.isArray(raw.errors) ? raw.errors : [])
    .map((e) => (e && typeof e === "object" ? String(e.message || e.errorType || "") : String(e || "")))
    .filter(Boolean);
  return { state: String(raw.searchState || ""), errors };
}

/** The post-game "Play again": back to the same lobby with the same settings. */
async function playAgain(connection) {
  try {
    await connection.request({ method: "POST", path: "/lol-lobby/v2/play-again", timeout: 15000 });
  } catch (error) {
    throw refused("The client refused to play again", error);
  }
  return { lobby: true };
}

// ---------------------------------------------------------------- queues

/**
 * The offered queues with the client's labels and availability. Without a client answer,
 * the fixed list is returned so the settings stay editable while League is closed.
 */
async function availableQueues(connection) {
  const raw = connection ? await connection.requestOrNull({ path: "/lol-game-queues/v1/queues" }) : null;
  if (!Array.isArray(raw)) {
    return OFFERED_QUEUE_IDS.map((queueId) => ({ queueId, label: QUEUE_LABELS[queueId], available: true, needsPositions: queueNeedsPositions(queueId) }));
  }
  const byId = new Map(raw.filter((q) => q && Number.isFinite(Number(q.id))).map((q) => [Number(q.id), q]));
  return OFFERED_QUEUE_IDS.filter((id) => byId.has(id)).map((queueId) => {
    const q = byId.get(queueId);
    return {
      queueId,
      label: String(q.name || "").trim() || QUEUE_LABELS[queueId],
      available: String(q.queueAvailability) === "Available",
      needsPositions: queueNeedsPositions(queueId, q),
    };
  });
}

module.exports = {
  OFFERED_QUEUE_IDS,
  POSITIONS,
  QUEUE_LABELS,
  availableQueues,
  clientMessage,
  ensureQueueLobby,
  playAgain,
  queueNeedsPositions,
  searchState,
  setPositionPreferences,
  startMatchmaking,
  stopMatchmaking,
};
