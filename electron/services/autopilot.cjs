/**
 * Queue autopilot: a session that opens the lobby of a queue, sets the roles, starts the
 * search and — when asked to keep playing — comes back to the lobby after each game and
 * queues again, until the requested number of games has been played.
 *
 * It is a small state machine over the gameflow phases published by the ActivityWatcher.
 * It never leaves a champion select or a game: stopping only cancels its timers, and
 * leaves the queue when the search is what is running.
 */
const { EventEmitter } = require("events");
const { LcuError } = require("../lcu/transport.cjs");
const queueApi = require("../lcu/queue.cjs");

const DEFAULT_AUTOPILOT_SETTINGS = {
  /** start the queue as soon as a one-click login is confirmed */
  queueAfterLogin: false,
  queueId: 420,
  primary: "FILL",
  secondary: "UNSELECTED",
  /** play again after each game until `games` is reached */
  keepPlaying: false,
  games: 1,
  /** time left on the post-game screen before playing again */
  requeueDelayMs: 15000,
};

const MAX_GAMES = 10;
const MIN_DELAY_MS = 3000;
const MAX_DELAY_MS = 120000;
/** After "play again" the client takes a moment to land in the lobby; don't wait forever. */
const LOBBY_WAIT_MS = 8000;

const IN_GAME_PHASES = new Set(["GameStart", "InProgress", "Reconnect"]);
const POST_GAME_PHASES = new Set(["WaitingForStats", "PreEndOfGame", "EndOfGame"]);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function sanitizeSettings(raw) {
  const input = raw && typeof raw === "object" ? raw : {};
  const position = (value, fallback) => {
    const text = String(value ?? "")
      .trim()
      .toUpperCase();
    return queueApi.POSITIONS.includes(text) ? text : fallback;
  };
  const queueId = Number(input.queueId);
  const games = Number(input.games);
  const delay = Number(input.requeueDelayMs);
  return {
    queueAfterLogin: !!input.queueAfterLogin,
    queueId: queueApi.OFFERED_QUEUE_IDS.includes(queueId) ? queueId : DEFAULT_AUTOPILOT_SETTINGS.queueId,
    primary: position(input.primary, DEFAULT_AUTOPILOT_SETTINGS.primary),
    secondary: position(input.secondary, DEFAULT_AUTOPILOT_SETTINGS.secondary),
    keepPlaying: !!input.keepPlaying,
    games: Number.isFinite(games) ? clamp(Math.round(games), 1, MAX_GAMES) : DEFAULT_AUTOPILOT_SETTINGS.games,
    requeueDelayMs: Number.isFinite(delay) ? clamp(Math.round(delay), MIN_DELAY_MS, MAX_DELAY_MS) : DEFAULT_AUTOPILOT_SETTINGS.requeueDelayMs,
  };
}

class AutopilotService extends EventEmitter {
  /**
   * @param {object} connection shared LcuConnection
   * @param {object} activity ActivityWatcher (phase events)
   * @param {object} [options]
   * @param {(status: object) => void} [options.sendStatus]
   * @param {{ setTimeout: Function, clearTimeout: Function, now: () => number }} [options.timers]
   * @param {(...args: unknown[]) => void} [options.log]
   * @param {object} [options.queue] queue operations (injectable for tests)
   */
  constructor(connection, activity, { sendStatus = () => {}, timers, log = () => {}, queue = queueApi } = {}) {
    super();
    this.connection = connection;
    this.activity = activity;
    this.sendStatus = sendStatus;
    this.timers = timers || { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id), now: () => Date.now() };
    this.log = log;
    this.queue = queue;

    this.settings = { ...DEFAULT_AUTOPILOT_SETTINGS };
    this.status = { active: false, stage: "idle", gamesPlayed: 0, gamesTarget: 0, queueId: null, message: "", nextActionAt: null, updatedAt: this.timers.now() };
    this.listening = false;
    this.sessionId = 0;
    /** Games of the session so far. Counted on the way into a game, so the id (which the
     *  phase event may carry stale) plays no part. */
    this.gamesPlayed = 0;
    this.requeueTimer = null;
    this.lobbyWaitTimer = null;
    this.lobbyWaitResolve = null;

    this.onPhase = (event) => this.#handlePhase(event || {});
    this.onState = ({ state } = {}) => {
      if (state === "disconnected" && this.status.active) this.#finish("error", "The League client closed — session ended.");
    };
  }

  // ---------------------------------------------------------------- settings & status

  setSettings(patch) {
    this.settings = sanitizeSettings({ ...this.settings, ...(patch && typeof patch === "object" ? patch : {}) });
    return this.getSettings();
  }

  getSettings() {
    return { ...this.settings };
  }

  getStatus() {
    return { ...this.status };
  }

  start() {
    if (this.listening) return;
    this.listening = true;
    this.activity.on("phase", this.onPhase);
    this.connection.on("state", this.onState);
  }

  stop() {
    if (!this.listening) return;
    this.listening = false;
    this.activity.off("phase", this.onPhase);
    this.connection.off("state", this.onState);
    this.#cancelTimers();
  }

  #publish(patch) {
    this.status = { ...this.status, ...patch, updatedAt: this.timers.now() };
    const snapshot = this.getStatus();
    this.sendStatus(snapshot);
    this.emit("status", snapshot);
  }

  // ---------------------------------------------------------------- session

  /** Opens the lobby, sets the roles when the queue asks for them and starts the search. */
  async startSession({ games, queueId, primary, secondary } = {}) {
    if (!this.connection.isConnected()) throw new LcuError("League client not connected", { code: "NOT_CONNECTED" });
    if (this.connection.restricted) throw new LcuError("League client features are disabled in this region", { code: "RESTRICTED" });

    this.#cancelTimers();
    this.sessionId += 1;
    this.gamesPlayed = 0;
    const requested = Number(games);
    const target = Number.isFinite(requested) && requested > 0 ? clamp(Math.round(requested), 1, MAX_GAMES) : this.settings.keepPlaying ? this.settings.games : 1;
    const queueId_ = Number(queueId ?? this.settings.queueId);
    this.#publish({ active: true, stage: "lobby", gamesPlayed: 0, gamesTarget: target, queueId: queueId_, message: "Opening the lobby…", nextActionAt: null });
    try {
      await this.#enterQueue(queueId_, { primary: primary ?? this.settings.primary, secondary: secondary ?? this.settings.secondary });
    } catch (error) {
      this.#finish("error", error && error.message ? error.message : "Could not start the session.");
      throw error;
    }
    return this.getStatus();
  }

  /** Cancels what is pending; leaves the queue only when the search is what is running. */
  async stopSession() {
    const inQueue = this.status.active && this.status.stage === "queue";
    this.sessionId += 1;
    this.#cancelTimers();
    if (inQueue) {
      try {
        await this.queue.stopMatchmaking(this.connection);
      } catch (error) {
        this.log("leaving the queue failed", error && error.message ? error.message : error);
      }
    }
    this.#publish({ active: false, stage: "idle", message: "Stopped.", nextActionAt: null });
    return this.getStatus();
  }

  async #enterQueue(queueId, positions) {
    await this.queue.ensureQueueLobby(this.connection, queueId);
    if (this.queue.queueNeedsPositions(queueId)) await this.queue.setPositionPreferences(this.connection, positions);
    await this.queue.startMatchmaking(this.connection);
    this.#publish({ stage: "queue", message: "In queue.", nextActionAt: null });
  }

  #handlePhase({ to, gameflow }) {
    if (!this.status.active) return;
    const gameId = Number(gameflow && gameflow.gameId) || 0;
    const stage = this.status.stage;
    this.log(`phase ${to} (game ${gameId || "?"}) while ${stage}, ${this.gamesPlayed}/${this.status.gamesTarget} games`);

    if (to === "Matchmaking") {
      this.#publish({ stage: "queue", message: "In queue." });
    } else if (to === "ReadyCheck") {
      this.#publish({ stage: "queue", message: "Match found." });
    } else if (to === "ChampSelect") {
      this.#publish({ stage: "champ-select", message: "Champion select." });
    } else if (IN_GAME_PHASES.has(to)) {
      // Entering a game counts it; further in-game phases (reconnect) belong to the same game
      if (stage !== "in-game") this.gamesPlayed += 1;
      this.#publish({ stage: "in-game", gamesPlayed: this.gamesPlayed, message: `Game ${this.gamesPlayed} of ${this.status.gamesTarget}.` });
    } else if (POST_GAME_PHASES.has(to)) {
      // WaitingForStats, PreEndOfGame and EndOfGame all follow the same game: handle the first only
      if (stage === "post-game" || stage === "requeue" || stage === "done") return;
      // A game whose start was missed (the session began mid-game) still counts
      if (stage !== "in-game") this.gamesPlayed += 1;
      if (this.gamesPlayed >= this.status.gamesTarget) {
        this.#finish("done", `Session complete: ${this.gamesPlayed} game${this.gamesPlayed === 1 ? "" : "s"} played.`);
        return;
      }
      const delay = this.settings.requeueDelayMs;
      this.#publish({ stage: "post-game", gamesPlayed: this.gamesPlayed, message: `Playing again in ${Math.round(delay / 1000)} s.`, nextActionAt: this.timers.now() + delay });
      const token = this.sessionId;
      this.requeueTimer = this.timers.setTimeout(() => {
        this.requeueTimer = null;
        this.#requeue(token).catch((error) => this.#finish("error", error && error.message ? error.message : "Could not play again."));
      }, delay);
    } else if (to === "Lobby") {
      if (stage === "requeue") this.#resolveLobbyWait();
    }
  }

  async #requeue(token) {
    this.#publish({ stage: "requeue", message: "Back to the lobby…", nextActionAt: null });
    try {
      await this.queue.playAgain(this.connection);
    } catch (error) {
      // The post-game screen may already be gone: the lobby is then opened from scratch below.
      this.log("play again refused", error && error.message ? error.message : error);
    }
    if (token !== this.sessionId) return;
    await this.#waitForLobby();
    if (token !== this.sessionId) return;
    await this.#enterQueue(this.status.queueId, { primary: this.settings.primary, secondary: this.settings.secondary });
  }

  #waitForLobby() {
    const current = this.activity.get ? this.activity.get() : null;
    if (current && current.phase === "Lobby") return Promise.resolve();
    return new Promise((resolve) => {
      this.lobbyWaitResolve = resolve;
      this.lobbyWaitTimer = this.timers.setTimeout(() => {
        this.lobbyWaitTimer = null;
        this.#resolveLobbyWait();
      }, LOBBY_WAIT_MS);
    });
  }

  #resolveLobbyWait() {
    if (this.lobbyWaitTimer) {
      this.timers.clearTimeout(this.lobbyWaitTimer);
      this.lobbyWaitTimer = null;
    }
    const resolve = this.lobbyWaitResolve;
    this.lobbyWaitResolve = null;
    if (resolve) resolve();
  }

  #cancelTimers() {
    if (this.requeueTimer) {
      this.timers.clearTimeout(this.requeueTimer);
      this.requeueTimer = null;
    }
    this.#resolveLobbyWait();
  }

  #finish(stage, message) {
    this.log(`session ${stage}: ${message}`);
    this.sessionId += 1;
    this.#cancelTimers();
    this.#publish({ active: false, stage, message, gamesPlayed: this.gamesPlayed, nextActionAt: null });
    this.emit(stage === "error" ? "error-ended" : "done", this.getStatus());
  }
}

module.exports = { AutopilotService, DEFAULT_AUTOPILOT_SETTINGS, sanitizeSettings };
