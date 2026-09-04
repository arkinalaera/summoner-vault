/**
 * Polls the official Live Client Data API (https://127.0.0.1:2999) while a game is in
 * progress and publishes a compact scoreboard. This API is documented by Riot and is only
 * reachable from the machine running the game.
 */
const { EventEmitter } = require("events");
const { liveGameSummary } = require("./normalize.cjs");

class LiveGameWatcher extends EventEmitter {
  constructor(connection, activity, { isEnabled = () => true, log = () => {}, intervalMs = 10000 } = {}) {
    super();
    this.connection = connection;
    this.activity = activity;
    this.isEnabled = isEnabled;
    this.log = log;
    this.intervalMs = intervalMs;
    this.timer = null;
    this.live = null;
    this.polling = false;
  }

  get() {
    return this.live;
  }

  start() {
    this.activity.on("phase", ({ to }) => {
      if (to === "InProgress") this.begin();
      else this.end();
    });
    if (this.activity.get().phase === "InProgress") this.begin();
  }

  stop() {
    this.end();
  }

  begin() {
    if (this.timer) return;
    this.poll();
    this.timer = setInterval(() => this.poll(), this.intervalMs);
    this.timer.unref?.();
  }

  end() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.live) {
      this.live = null;
      this.emit("live", null);
    }
  }

  async poll() {
    if (!this.isEnabled() || this.polling) return;
    this.polling = true;
    try {
      const [gameStats, playerList, activePlayerName] = await Promise.all([
        this.connection.liveClientRequest("/liveclientdata/gamestats"),
        this.connection.liveClientRequest("/liveclientdata/playerlist"),
        this.connection.liveClientRequest("/liveclientdata/activeplayername").catch(() => ""),
      ]);
      const summary = liveGameSummary({ gameStats, playerList, activePlayerName: typeof activePlayerName === "string" ? activePlayerName : "" });
      if (summary) {
        this.live = summary;
        this.emit("live", summary);
      }
    } catch {
      // The game is still loading, or already over: nothing to report.
    } finally {
      this.polling = false;
    }
  }
}

module.exports = { LiveGameWatcher };
