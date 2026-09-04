/**
 * Captures the end-of-game statistics block as soon as a game ends, together with the
 * post-game ranked standing and the champion mastery update, and hands them to the renderer.
 * Custom games are included — they are invisible to the public Riot API.
 */
const { EventEmitter } = require("events");
const { endOfGameSummary, rankedSummary, masteryUpdateSummary } = require("./normalize.cjs");

const CAPTURE_PHASES = new Set(["WaitingForStats", "PreEndOfGame", "EndOfGame"]);
const MAX_ATTEMPTS = 8;
const RETRY_DELAY_MS = 2500;
const RANKED_SETTLE_MS = 2000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class EndOfGameWatcher extends EventEmitter {
  constructor(connection, activity, session, { isEnabled = () => true, log = () => {} } = {}) {
    super();
    this.connection = connection;
    this.activity = activity;
    this.session = session;
    this.isEnabled = isEnabled;
    this.log = log;
    this.lastGame = null;
    this.lastCapturedGameId = 0;
    this.capturing = false;
    this.unsubscribe = null;
  }

  getLast() {
    return this.lastGame;
  }

  start() {
    this.activity.on("phase", ({ to }) => {
      if (CAPTURE_PHASES.has(to)) this.capture("phase").catch((error) => this.log("end-of-game capture failed", error?.message || error));
    });
    this.unsubscribe = this.connection.subscribe("/lol-end-of-game/v1/eog-stats-block", ({ data, eventType }) => {
      if (eventType === "Delete" || !data || !data.gameId) return;
      this.capture("event", data).catch((error) => this.log("end-of-game capture failed", error?.message || error));
    });
  }

  stop() {
    if (this.unsubscribe) this.unsubscribe();
    this.unsubscribe = null;
  }

  async capture(trigger, initial = null) {
    if (!this.isEnabled() || this.capturing) return;
    this.capturing = true;
    try {
      let raw = initial;
      for (let attempt = 0; attempt < MAX_ATTEMPTS && !(raw && raw.gameId); attempt++) {
        if (attempt > 0) await sleep(RETRY_DELAY_MS);
        if (!this.connection.isConnected()) return;
        raw = await this.connection.requestOrNull({ path: "/lol-end-of-game/v1/eog-stats-block" });
      }
      if (!raw || !raw.gameId || raw.gameId === this.lastCapturedGameId) return;
      const eog = endOfGameSummary(raw);
      if (!eog) return;
      this.lastCapturedGameId = raw.gameId;

      // LP/rank are written a moment after the stats block; a short wait avoids stale numbers.
      await sleep(RANKED_SETTLE_MS);
      const [rankedRaw, masteryRaw] = await Promise.all([
        this.connection.requestOrNull({ path: "/lol-ranked/v1/current-ranked-stats" }).catch(() => null),
        this.connection.requestOrNull({ path: "/lol-end-of-game/v1/champion-mastery-updates" }).catch(() => null),
      ]);
      const status = this.session.getStatus();
      const gameflow = this.activity.get().gameflow;
      const payload = {
        eog,
        ranked: rankedSummary(rankedRaw),
        mastery: masteryUpdateSummary(masteryRaw),
        platformId: (gameflow && gameflow.platformId) || status.platformId || null,
        region: status.region,
        localPuuid: eog.localPuuid || status.summoner?.puuid || "",
        capturedAt: Date.now(),
        trigger,
      };
      this.lastGame = payload;
      this.log(`game ${eog.gameId} captured (${trigger})`);
      this.emit("game-ended", payload);
    } finally {
      this.capturing = false;
    }
  }
}

module.exports = { EndOfGameWatcher };
