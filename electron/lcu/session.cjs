/**
 * Tracks who is signed in to the client, on which region, and the state of the client itself.
 * Publishes a single `status` object consumed by the renderer (sidebar, dialogs, fallbacks).
 *
 * Events are hints, never proof: the client also delivers child-resource updates (JWT
 * refreshes) and partial payloads, so anything that would sign the player *out* is confirmed
 * with a request first, and a slow reconciliation poll catches whatever the socket missed.
 */
const { EventEmitter } = require("events");
const { summonerSummary, normalizeRegion, platformForRegion } = require("./normalize.cjs");

const RESTRICTED_REGIONS = new Set(["KR"]);
const RECONCILE_INTERVAL_MS = 20000;
const VERIFY_EVERY_TICKS = 3; // signed-in state re-checked every 60 s
const LOGIN_RETRY_ATTEMPTS = 12;
const LOGIN_RETRY_DELAY_MS = 1500;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class SessionWatcher extends EventEmitter {
  constructor(connection, { log = () => {} } = {}) {
    super();
    this.connection = connection;
    this.log = log;
    this.unsubscribes = [];
    this.status = this.#baseStatus();
    this.reconcileTimer = null;
    this.reconcileTicks = 0;
    this.verifyTimer = null;
    this.refreshing = null;
  }

  #baseStatus() {
    return {
      state: "disconnected",
      restricted: false,
      clientRunning: false,
      loggedIn: false,
      summoner: null,
      region: null,
      rawRegion: "",
      platformId: null,
      locale: "",
      loginState: "",
      patch: null,
      source: null,
      port: null,
      wsConnected: false,
      tlsMode: this.connection.http.mode,
      lastError: null,
      updatedAt: Date.now(),
    };
  }

  getStatus() {
    return { ...this.status, summoner: this.status.summoner ? { ...this.status.summoner } : null };
  }

  start() {
    this.connection.on("state", ({ state, reason }) => {
      if (state === "connected") {
        this.refresh().catch((error) => this.log("session refresh failed", error?.message || error));
        this.#startReconcile();
      } else if (state === "disconnected") {
        this.#stopReconcile();
        const previous = this.status.summoner;
        this.status = { ...this.#baseStatus(), lastError: reason && reason !== "stopped" ? reason : null };
        this.#publish();
        if (previous) this.emit("summoner", { previous, current: null });
      } else {
        this.#patch({ state, clientRunning: true });
      }
    });
    this.connection.on("restricted", (restricted) => this.#patch({ restricted }));

    this.unsubscribes.push(
      this.connection.subscribe("/lol-summoner/v1/current-summoner", ({ data, eventType }) => {
        if (eventType === "Delete") {
          this.#setSummoner(null);
          return;
        }
        const summoner = summonerSummary(data);
        if (summoner) this.#setSummoner(summoner);
        else this.#scheduleVerify(); // partial payload: ask the client instead of guessing
      }),
      this.connection.subscribe("/lol-login/v1/session", ({ data, eventType }) => {
        const loginState = eventType === "Delete" ? "" : String(data?.state || "");
        this.#patch({ loginState });
        if (loginState === "SUCCEEDED") {
          if (!this.status.summoner) this.#refreshSummoner({ retries: LOGIN_RETRY_ATTEMPTS }).catch(() => {});
        } else if (loginState === "LOGGING_OUT") {
          this.#setSummoner(null);
        } else {
          this.#scheduleVerify();
        }
      }),
      this.connection.subscribe("/lol-patch/v1/products/league_of_legends/state", ({ data, eventType }) => {
        this.#patch({ patch: eventType === "Delete" ? null : this.#patchSummary(data) });
      }),
    );
  }

  stop() {
    for (const off of this.unsubscribes) off();
    this.unsubscribes = [];
    this.#stopReconcile();
  }

  async refresh() {
    if (!this.connection.isConnected()) return;
    const state = this.connection.getState();
    this.#patch({ state: "connected", clientRunning: true, source: state.source, port: state.port, wsConnected: state.wsConnected, tlsMode: state.tlsMode, lastError: null }, false);

    // Region first: it decides whether the rest may run at all (policy restriction).
    try {
      const locale = await this.connection.request({ path: "/riotclient/region-locale", allowRestricted: true });
      const rawRegion = String(locale?.region || "").toUpperCase();
      const region = normalizeRegion(rawRegion);
      const restricted = RESTRICTED_REGIONS.has(rawRegion);
      this.connection.setRestricted(restricted);
      this.#patch({ rawRegion, region, platformId: platformForRegion(region), locale: String(locale?.locale || ""), restricted }, false);
    } catch (error) {
      this.log("region lookup failed", error?.message || error);
    }

    if (!this.status.restricted) {
      await this.#refreshSummoner({ publish: false });
      try {
        const login = await this.connection.requestOrNull({ path: "/lol-login/v1/session" });
        this.#patch({ loginState: String(login?.state || "") }, false);
      } catch {
        /* optional */
      }
      try {
        const patch = await this.connection.requestOrNull({ path: "/lol-patch/v1/products/league_of_legends/state" });
        this.#patch({ patch: this.#patchSummary(patch) }, false);
      } catch {
        /* optional */
      }
    }
    this.#publish();
  }

  /**
   * Reads the current summoner. With `retries`, keeps asking while the client answers 404
   * (the summoner plugin loads a moment after the login succeeds).
   */
  async #refreshSummoner({ publish = true, retries = 0 } = {}) {
    if (this.refreshing) return this.refreshing;
    this.refreshing = (async () => {
      for (let attempt = 0; ; attempt++) {
        if (!this.connection.isConnected() || this.connection.restricted) return;
        try {
          const raw = await this.connection.requestOrNull({ path: "/lol-summoner/v1/current-summoner" });
          const summoner = summonerSummary(raw);
          if (summoner || attempt >= retries) {
            this.#setSummoner(summoner, publish);
            return;
          }
        } catch (error) {
          this.log("current summoner lookup failed", error?.message || error);
          if (attempt >= retries) return;
        }
        await sleep(LOGIN_RETRY_DELAY_MS);
      }
    })().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  /** Debounced GET confirming the signed-in state after an ambiguous event. */
  #scheduleVerify() {
    if (this.verifyTimer) return;
    this.verifyTimer = setTimeout(() => {
      this.verifyTimer = null;
      this.#refreshSummoner().catch(() => {});
    }, 750);
    this.verifyTimer.unref?.();
  }

  #startReconcile() {
    this.#stopReconcile();
    this.reconcileTicks = 0;
    this.reconcileTimer = setInterval(() => {
      if (!this.connection.isConnected() || this.connection.restricted) return;
      this.reconcileTicks += 1;
      // Not signed in: look often (cheap 404 until the player signs in). Signed in: re-check every minute.
      if (!this.status.summoner || this.reconcileTicks % VERIFY_EVERY_TICKS === 0) {
        this.#refreshSummoner().catch(() => {});
      }
    }, RECONCILE_INTERVAL_MS);
    this.reconcileTimer.unref?.();
  }

  #stopReconcile() {
    if (this.reconcileTimer) clearInterval(this.reconcileTimer);
    this.reconcileTimer = null;
    if (this.verifyTimer) clearTimeout(this.verifyTimer);
    this.verifyTimer = null;
  }

  #patchSummary(raw) {
    if (!raw || typeof raw !== "object") return null;
    return {
      action: String(raw.action || "Idle"),
      isUpToDate: raw.isUpToDate !== false,
      isUpdateAvailable: raw.isUpdateAvailable === true,
      percentPatched: typeof raw.percentPatched === "number" ? raw.percentPatched : 100,
    };
  }

  #setSummoner(summoner, publish = true) {
    const previous = this.status.summoner;
    const changed = (previous?.puuid || "") !== (summoner?.puuid || "");
    this.#patch({ summoner, loggedIn: !!summoner }, publish);
    if (changed) this.emit("summoner", { previous, current: summoner });
  }

  #patch(partial, publish = true) {
    this.status = { ...this.status, ...partial, updatedAt: Date.now() };
    if (publish) this.#publish();
  }

  #publish() {
    const state = this.connection.getState();
    this.status = { ...this.status, wsConnected: state.wsConnected, tlsMode: state.tlsMode, updatedAt: Date.now() };
    this.emit("status", this.getStatus());
  }
}

module.exports = { SessionWatcher };
