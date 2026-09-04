/**
 * Auto accept of ready checks.
 * Uses the shared LCU connection: the WebSocket event on /lol-matchmaking/v1/ready-check
 * triggers an immediate check, and a slow poll remains as a safety net.
 */
const POLL_INTERVAL_MS = 4000;

class ReadyCheckService {
  constructor(sendStatus, connection) {
    this.sendStatus = sendStatus;
    this.connection = connection;
    this.interval = null;
    this.unsubscribe = null;
    this.autoAcceptEnabled = false;
    this.lastErrorLoggedAt = 0;
    this.lastAcceptedAt = 0;
    this.ticking = false;
  }

  /** Kept for compatibility: credentials no longer depend on the configured path. */
  setLeaguePath() {}

  setAutoAcceptEnabled(enabled) {
    this.autoAcceptEnabled = !!enabled;
  }

  getAutoAcceptEnabled() {
    return this.autoAcceptEnabled;
  }

  start() {
    if (this.interval) return;
    this.interval = setInterval(() => {
      this.tick().catch((error) => this.logError("tick failure", error));
    }, POLL_INTERVAL_MS);
    this.interval.unref?.();
    this.unsubscribe = this.connection.subscribe("/lol-matchmaking/v1/ready-check", ({ data, eventType }) => {
      if (eventType === "Delete" || !data) return;
      if (String(data.state || "").toLowerCase() === "inprogress") {
        this.tick(data).catch((error) => this.logError("event tick failure", error));
      }
    });
  }

  stop() {
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
    if (this.unsubscribe) this.unsubscribe();
    this.unsubscribe = null;
  }

  async tick(known) {
    if (!this.autoAcceptEnabled || !this.connection.isConnected() || this.connection.restricted || this.ticking) return;
    this.ticking = true;
    try {
      const readyState = known || (await this.connection.requestOrNull({ path: "/lol-matchmaking/v1/ready-check" }));
      if (!readyState) return;
      const state = String(readyState.state || "").trim().toLowerCase();
      if (state !== "inprogress") return;
      const response = String(readyState.playerResponse || readyState.localPlayer?.response || readyState.localPlayer?.playerResponse || "")
        .trim()
        .toLowerCase();
      if (response === "accepted") return;
      // A ready check lasts ~12 s; never spam accept.
      if (Date.now() - this.lastAcceptedAt < 3000) return;
      await this.connection.request({ method: "POST", path: "/lol-matchmaking/v1/ready-check/accept" });
      this.lastAcceptedAt = Date.now();
      this.sendStatus({ step: "ready-check", kind: "success", message: "Match accepted automatically.", timestamp: Date.now() });
    } catch (error) {
      if (error && error.status === 404) return; // no ready check right now
      this.logError("ready-check failed", error);
    } finally {
      this.ticking = false;
    }
  }

  logError(context, error) {
    const now = Date.now();
    if (now - this.lastErrorLoggedAt > 5000) {
      console.warn("[ReadyCheckService]", context, error?.message ?? error);
      this.lastErrorLoggedAt = now;
    }
  }
}

module.exports = { ReadyCheckService };
