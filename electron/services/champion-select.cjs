/**
 * Auto pick & ban in champion select.
 * Decisions come from champion-select-logic.cjs (ordered lists per assigned role with a
 * default list, and a ban list that never bans what an ally declared); the client's own
 * pickable / bannable champion lists are consulted so a banned, taken or unowned champion
 * falls through to the next one. Requests go through the shared LCU connection and the
 * champ-select WebSocket event wakes the loop immediately (the 1 s poll stays as a safety
 * net and only runs while the client reports the ChampSelect phase).
 */
const { chooseBan, choosePick, legacyFields, normalizeSettings } = require("./champion-select-logic.cjs");

const POLL_INTERVAL_MS = 1000;
const EVENT_DEBOUNCE_MS = 150;
const SESSION_PATH = "/lol-champ-select/v1/session";
const PICKABLE_PATH = "/lol-champ-select/v1/pickable-champion-ids";
const BANNABLE_PATH = "/lol-champ-select/v1/bannable-champion-ids";

function findAction(session, localCellId, type) {
  for (const group of Array.isArray(session.actions) ? session.actions : []) {
    for (const action of Array.isArray(group) ? group : []) {
      if (action && action.actorCellId === localCellId && action.type === type && !action.completed && action.isInProgress) return action;
    }
  }
  return null;
}

function actionChampion(session, actionId) {
  for (const group of Array.isArray(session?.actions) ? session.actions : []) {
    for (const action of Array.isArray(group) ? group : []) {
      if (action && action.id === actionId) return Number(action.championId) || 0;
    }
  }
  return 0;
}

class ChampionSelectService {
  constructor(sendStatus, connection, { isInChampSelect = () => true, settleMs = 500 } = {}) {
    this.sendStatus = sendStatus;
    this.connection = connection;
    this.isInChampSelect = isInChampSelect;
    this.settleMs = settleMs;
    this.interval = null;
    this.unsubscribe = null;
    this.eventTimer = null;
    this.lastErrorLoggedAt = 0;
    this.ticking = false;

    this.settings = normalizeSettings(null);

    this.currentSessionId = null;
    this.hasBanned = false;
    this.hasPrePicked = false;
    this.hasPicked = false;
    this.hasLocked = false;
  }

  /** Kept for compatibility: credentials no longer depend on the configured path. */
  setLeaguePath() {}

  /** Accepts the lists (`picks` per role, `bans`) as well as the first version's single pick and ban. */
  setAutoPickBanSettings(raw) {
    this.settings = normalizeSettings(raw);
    console.log("[ChampionSelectService]", "Settings updated:", { enabled: this.settings.enabled, picks: this.settings.picks, bans: this.settings.bans });
  }

  /** The lists, plus the first version's fields for older callers. */
  getAutoPickBanSettings() {
    const picks = {};
    for (const key of Object.keys(this.settings.picks)) picks[key] = [...this.settings.picks[key]];
    return { enabled: this.settings.enabled, picks, bans: [...this.settings.bans], ...legacyFields(this.settings) };
  }

  get autoPickBanEnabled() {
    return this.settings.enabled;
  }

  start() {
    if (this.interval) return;
    this.interval = setInterval(() => {
      if (!this.isInChampSelect()) return;
      this.tick().catch((error) => this.logError("tick failure", error));
    }, POLL_INTERVAL_MS);
    this.interval.unref?.();
    this.unsubscribe = this.connection.subscribe(SESSION_PATH, ({ eventType }) => {
      if (eventType === "Delete") {
        this.resetSessionState();
        return;
      }
      if (this.eventTimer) return;
      this.eventTimer = setTimeout(() => {
        this.eventTimer = null;
        this.tick().catch((error) => this.logError("event tick failure", error));
      }, EVENT_DEBOUNCE_MS);
    });
  }

  stop() {
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
    if (this.unsubscribe) this.unsubscribe();
    this.unsubscribe = null;
    if (this.eventTimer) clearTimeout(this.eventTimer);
    this.eventTimer = null;
  }

  request(options) {
    return this.connection.request(options);
  }

  /** The client's list of champion ids, null when it does not answer (older clients). */
  async championIds(path) {
    const raw = await this.connection.requestOrNull({ path });
    return Array.isArray(raw) ? raw.map(Number).filter((id) => id > 0) : null;
  }

  async tick() {
    if (!this.settings.enabled || !this.connection.isConnected() || this.connection.restricted || this.ticking) return;
    this.ticking = true;
    try {
      const session = await this.connection.requestOrNull({ path: SESSION_PATH });
      if (!session) {
        this.resetSessionState();
        return;
      }

      // New session detected
      if (session.timer?.adjustedTimeLeftInPhase && this.currentSessionId !== session.timer.internalNowInEpochMs) {
        this.currentSessionId = session.timer.internalNowInEpochMs;
        console.log("[ChampionSelectService]", "New champion select session detected");
        this.hasBanned = false;
        this.hasPrePicked = false;
        this.hasPicked = false;
        this.hasLocked = false;
      }

      const localPlayerCellId = session.localPlayerCellId;
      const myTeam = session.myTeam || [];
      const localCell = myTeam.find((cell) => cell.cellId === localPlayerCellId);
      if (!localCell) return;

      const currentPhase = session.timer?.phase;

      // BAN phase
      if (currentPhase === "BAN_PICK" && this.settings.bans.length > 0 && !this.hasBanned) {
        const action = findAction(session, localPlayerCellId, "ban");
        if (action) {
          const bannable = await this.championIds(BANNABLE_PATH);
          const championId = chooseBan({ session, settings: this.settings, bannable });
          if (championId) {
            await this.performBan(action.id, championId);
            this.hasBanned = true;
          }
        }
      }

      // Pre-pick (planning): declare the intended champion to the team
      if ((currentPhase === "PLANNING" || currentPhase === "BAN_PICK") && !this.hasPrePicked) {
        const championId = choosePick({ session, settings: this.settings, pickable: await this.championIds(PICKABLE_PATH) });
        if (championId) {
          await this.performPrePick(championId);
          this.hasPrePicked = true;
        }
      }

      // Pick and lock
      if (currentPhase === "BAN_PICK" && !this.hasLocked) {
        const action = findAction(session, localPlayerCellId, "pick");
        if (action) {
          const championId = choosePick({ session, settings: this.settings, pickable: await this.championIds(PICKABLE_PATH) });
          if (!championId) return;
          if (Number(action.championId) !== championId) {
            const selected = await this.selectChampion(action.id, championId);
            if (!selected) return;
            this.hasPicked = true;
            await this.sleep(this.settleMs);
          }
          // Lock only what the client confirms it applied
          const updated = await this.connection.requestOrNull({ path: SESSION_PATH });
          if (actionChampion(updated, action.id) !== championId) return;
          const locked = await this.lockInChampion(action.id, championId);
          if (locked) this.hasLocked = true;
        }
      }
    } catch (error) {
      if (error && error.status === 404) {
        this.resetSessionState();
        return;
      }
      if (error && error.body) console.warn("[ChampionSelectService]", "LCU error body", error.body);
      this.logError("champion-select polling failed", error);
    } finally {
      this.ticking = false;
    }
  }

  async performBan(actionId, championId) {
    try {
      await this.request({ method: "PATCH", path: `${SESSION_PATH}/actions/${actionId}`, body: { championId } });
      await this.request({ method: "POST", path: `${SESSION_PATH}/actions/${actionId}/complete` });
      console.log("[ChampionSelectService]", `Champion ${championId} banned automatically`);
      this.sendStatus({ step: "champion-select", kind: "success", message: "Champion banned automatically.", timestamp: Date.now() });
    } catch (error) {
      console.error("[ChampionSelectService]", "Failed to ban champion:", error?.message || error);
      this.sendStatus({ step: "champion-select", kind: "error", message: "Automatic ban failed.", timestamp: Date.now() });
    }
  }

  async performPrePick(championId) {
    try {
      await this.request({ method: "PATCH", path: `${SESSION_PATH}/my-selection`, body: { championId } });
      console.log("[ChampionSelectService]", `Champion ${championId} pre-picked`);
    } catch (error) {
      console.error("[ChampionSelectService]", "Failed to pre-pick champion:", error?.message || error);
    }
  }

  async selectChampion(actionId, championId) {
    try {
      await this.request({ method: "PATCH", path: `${SESSION_PATH}/actions/${actionId}`, body: { championId } });
      console.log("[ChampionSelectService]", `Champion ${championId} selected`);
      return true;
    } catch (error) {
      console.error("[ChampionSelectService]", "Failed to select champion:", error?.message || error);
      return false;
    }
  }

  async lockInChampion(actionId, championId) {
    try {
      await this.request({ method: "PATCH", path: `${SESSION_PATH}/actions/${actionId}`, body: { championId, completed: true } });
      console.log("[ChampionSelectService]", `Champion ${championId} locked in via PATCH`);
      this.sendStatus({ step: "champion-select", kind: "success", message: "Champion picked and locked in automatically.", timestamp: Date.now() });
      return true;
    } catch (error) {
      console.error("[ChampionSelectService]", "Failed to lock in via PATCH:", error?.message || error);
      try {
        await this.request({ method: "POST", path: `${SESSION_PATH}/actions/${actionId}/complete` });
        console.log("[ChampionSelectService]", "Champion locked in via POST /complete");
        this.sendStatus({ step: "champion-select", kind: "success", message: "Champion picked and locked in automatically.", timestamp: Date.now() });
        return true;
      } catch (fallbackError) {
        console.error("[ChampionSelectService]", "Fallback also failed:", fallbackError?.message || fallbackError);
        return false;
      }
    }
  }

  sleep(ms) {
    if (!ms) return Promise.resolve();
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  resetSessionState() {
    if (this.currentSessionId !== null) {
      console.log("[ChampionSelectService]", "Exited champion select, resetting state");
      this.currentSessionId = null;
      this.hasBanned = false;
      this.hasPrePicked = false;
      this.hasPicked = false;
      this.hasLocked = false;
    }
  }

  logError(context, error) {
    const now = Date.now();
    if (now - this.lastErrorLoggedAt > 5000) {
      console.warn("[ChampionSelectService]", context, error?.message ?? error);
      this.lastErrorLoggedAt = now;
    }
  }
}

module.exports = { ChampionSelectService };
