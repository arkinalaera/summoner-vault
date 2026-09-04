/**
 * Follows what the player is doing in the client: gameflow phase, lobby, queue, ready check
 * and champion select. Everything is event-driven (WebSocket) with one initial fetch when the
 * connection is established; the renderer receives a throttled `activity` snapshot.
 */
const { EventEmitter } = require("events");
const { gameflowSummary, lobbySummary, champSelectSummary, matchmakingSummary, readyCheckSummary } = require("./normalize.cjs");

const PHASES_WITHOUT_LOBBY = new Set(["None"]);
const PHASES_WITH_CHAMP_SELECT = new Set(["ChampSelect"]);

class ActivityWatcher extends EventEmitter {
  constructor(connection, session, { log = () => {}, throttleMs = 250 } = {}) {
    super();
    this.connection = connection;
    this.session = session;
    this.log = log;
    this.throttleMs = throttleMs;
    this.activity = this.#empty();
    this.emitTimer = null;
    this.unsubscribes = [];
  }

  #empty() {
    return { phase: "None", gameflow: null, lobby: null, champSelect: null, matchmaking: null, readyCheck: null, updatedAt: Date.now() };
  }

  get() {
    return this.activity;
  }

  start() {
    this.connection.on("state", ({ state }) => {
      if (state === "disconnected") this.#reset();
    });
    this.session.on("summoner", ({ current }) => {
      if (current) this.refresh().catch((error) => this.log("activity refresh failed", error?.message || error));
      else this.#reset();
    });
    this.connection.on("restricted", (restricted) => {
      if (restricted) this.#reset();
    });

    const localPuuid = () => this.session.getStatus().summoner?.puuid || "";
    this.unsubscribes.push(
      this.connection.subscribe("/lol-gameflow/v1/gameflow-phase", ({ data, eventType }) => {
        this.#setPhase(eventType === "Delete" ? "None" : String(data || "None"));
      }),
      this.connection.subscribe("/lol-gameflow/v1/session", ({ data, eventType }) => {
        const gameflow = eventType === "Delete" ? null : gameflowSummary(data);
        this.#update({ gameflow });
        if (gameflow?.phase) this.#setPhase(gameflow.phase);
      }),
      this.connection.subscribe("/lol-lobby/v2/lobby", ({ data, eventType }) => {
        this.#update({ lobby: eventType === "Delete" ? null : lobbySummary(data, localPuuid()) });
      }),
      this.connection.subscribe("/lol-champ-select/v1/session", ({ data, eventType }) => {
        this.#update({ champSelect: eventType === "Delete" ? null : champSelectSummary(data) });
      }),
      this.connection.subscribe("/lol-matchmaking/v1/search", ({ data, eventType }) => {
        this.#update({ matchmaking: eventType === "Delete" ? null : matchmakingSummary(data) });
      }),
      this.connection.subscribe("/lol-matchmaking/v1/ready-check", ({ data, eventType }) => {
        this.#update({ readyCheck: eventType === "Delete" ? null : readyCheckSummary(data) });
      }),
    );
  }

  stop() {
    for (const off of this.unsubscribes) off();
    this.unsubscribes = [];
    if (this.emitTimer) clearTimeout(this.emitTimer);
    this.emitTimer = null;
  }

  /** Full fetch of the current state (used when the connection or the account changes). */
  async refresh() {
    if (!this.connection.isConnected() || this.connection.restricted) return;
    const localPuuid = this.session.getStatus().summoner?.puuid || "";
    const get = (path) => this.connection.requestOrNull({ path }).catch((error) => {
      this.log(`activity fetch ${path} failed`, error?.message || error);
      return null;
    });
    const [phase, session, lobby, champSelect, search, readyCheck] = await Promise.all([
      get("/lol-gameflow/v1/gameflow-phase"),
      get("/lol-gameflow/v1/session"),
      get("/lol-lobby/v2/lobby"),
      get("/lol-champ-select/v1/session"),
      get("/lol-matchmaking/v1/search"),
      get("/lol-matchmaking/v1/ready-check"),
    ]);
    const gameflow = gameflowSummary(session);
    this.#update({
      gameflow,
      lobby: lobbySummary(lobby, localPuuid),
      champSelect: champSelectSummary(champSelect),
      matchmaking: matchmakingSummary(search),
      readyCheck: readyCheckSummary(readyCheck),
    });
    this.#setPhase(typeof phase === "string" && phase ? phase : gameflow?.phase || "None");
  }

  #setPhase(next) {
    const from = this.activity.phase;
    if (from === next) return;
    const patch = { phase: next };
    if (PHASES_WITHOUT_LOBBY.has(next)) patch.lobby = null;
    if (!PHASES_WITH_CHAMP_SELECT.has(next)) patch.champSelect = null;
    if (next !== "ReadyCheck") patch.readyCheck = null;
    if (next !== "Matchmaking" && next !== "ReadyCheck") patch.matchmaking = null;
    this.#update(patch);
    this.emit("phase", { from, to: next, gameflow: this.activity.gameflow });
  }

  #update(partial) {
    this.activity = { ...this.activity, ...partial, updatedAt: Date.now() };
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null;
      this.emit("activity", this.activity);
    }, this.throttleMs);
    this.emitTimer.unref?.();
  }

  #reset() {
    const hadPhase = this.activity.phase;
    this.activity = this.#empty();
    if (this.emitTimer) clearTimeout(this.emitTimer);
    this.emitTimer = null;
    this.emit("activity", this.activity);
    if (hadPhase !== "None") this.emit("phase", { from: hadPhase, to: "None", gameflow: null });
  }
}

module.exports = { ActivityWatcher };
