/**
 * Single connection to the League Client used by every service in the main process.
 *
 * State machine: disconnected → connecting → connected → (loss) → disconnected.
 * While disconnected the lockfile is polled every few seconds (a process scan runs less
 * often); once credentials are found the HTTP API is probed, the WebSocket is opened and
 * every registered subscription is (re)applied. A 401, a refused connection or a closed
 * socket drops the credentials and restarts discovery with a short backoff.
 *
 * The app must keep working when League is not running: every consumer checks
 * `isConnected()` or catches the NOT_CONNECTED LcuError thrown by `request()`.
 */
const { EventEmitter } = require("events");
const { discoverCredentials, isProcessAlive } = require("./credentials.cjs");
const { LcuHttp, LcuError } = require("./transport.cjs");
const { LcuSocket } = require("./socket.cjs");

const LOCKFILE_POLL_MS = 3000;
const PROCESS_SCAN_EVERY_MS = 12000;
const LIVENESS_CHECK_MS = 10000;
const RECONNECT_BACKOFF_MS = [1000, 2000, 4000, 8000, 10000];
const PROBE_PATH = "/riotclient/region-locale";

class LcuConnection extends EventEmitter {
  /**
   * @param {object} options
   * @param {() => string} [options.getLeaguePath] RiotClientServices.exe path from settings
   * @param {string} [options.lockfileOverride]
   * @param {(message:string, ...rest:unknown[]) => void} [options.log]
   * @param {LcuHttp} [options.http]
   */
  constructor({ getLeaguePath = () => "", lockfileOverride, log = () => {}, http } = {}) {
    super();
    this.getLeaguePath = getLeaguePath;
    this.lockfileOverride = lockfileOverride;
    this.log = log;
    this.http = http || new LcuHttp({ log: (m) => this.log(m) });
    this.state = "disconnected";
    this.credentials = null;
    this.socket = null;
    this.subscriptions = new Map(); // path -> Set<handler>
    this.timer = null;
    this.livenessTimer = null;
    this.lastProcessScanAt = 0;
    this.failures = 0;
    this.lastError = null;
    this.connectedAt = null;
    this.restricted = false;
    this.running = false;
    this.connectAttempt = 0;
  }

  // ------------------------------------------------------------ lifecycle
  start() {
    if (this.running) return;
    this.running = true;
    this.#schedule(0);
  }

  stop() {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.#stopLiveness();
    this.#teardownSocket();
    this.credentials = null;
    this.#setState("disconnected", "stopped");
  }

  isConnected() {
    return this.state === "connected" && !!this.credentials;
  }

  /** Marks the client as policy-restricted (Korea): keeps the connection but blocks requests. */
  setRestricted(flag) {
    if (this.restricted === !!flag) return;
    this.restricted = !!flag;
    this.emit("restricted", this.restricted);
  }

  getState() {
    return {
      state: this.state,
      restricted: this.restricted,
      source: this.credentials ? this.credentials.source : null,
      port: this.credentials ? this.credentials.port : null,
      pid: this.credentials ? this.credentials.pid : null,
      lockfile: this.credentials ? this.credentials.lockfile || null : null,
      wsConnected: !!this.socket && this.socket.isOpen,
      tlsMode: this.http.mode,
      connectedAt: this.connectedAt,
      lastError: this.lastError,
    };
  }

  getCredentials() {
    return this.credentials;
  }

  // ------------------------------------------------------------ requests
  /**
   * Performs an authenticated request against the client.
   * @param {{method?:string,path:string,body?:unknown,timeout?:number,allowRestricted?:boolean}} options
   */
  async request(options) {
    if (!this.credentials || this.state === "disconnected") {
      throw new LcuError("League client not connected", { code: "NOT_CONNECTED", method: options?.method, path: options?.path });
    }
    if (this.restricted && !options?.allowRestricted) {
      throw new LcuError("League client features are disabled in this region", { code: "RESTRICTED", method: options?.method, path: options?.path });
    }
    const { port, password } = this.credentials;
    try {
      return await this.http.request({ port, password, ...options });
    } catch (error) {
      if (error && (error.status === 401 || error.code === "ECONNREFUSED" || error.code === "ECONNRESET")) {
        this.#lost(error.status === 401 ? "unauthorized" : error.code.toLowerCase());
      }
      throw error;
    }
  }

  /** Like request() but resolves `null` on 404 (resource absent, e.g. no lobby). */
  async requestOrNull(options) {
    try {
      const value = await this.request(options);
      return value === undefined ? null : value;
    } catch (error) {
      if (error && error.status === 404) return null;
      throw error;
    }
  }

  /** Request against the Live Client Data API (in-game, port 2999, unauthenticated). */
  liveClientRequest(path, { timeout = 4000 } = {}) {
    const port = Number(process.env.SV_LIVE_CLIENT_PORT) || 2999;
    return this.http.request({ port, password: null, path, timeout });
  }

  // ------------------------------------------------------------ events
  /**
   * Subscribes to the events of one endpoint. Handlers receive ({ data, eventType, uri }).
   *
   * The client delivers the events of child resources under the parent's subscription
   * (e.g. `/lol-summoner/v1/current-summoner/jwt` for `/lol-summoner/v1/current-summoner`),
   * with the child's payload. Handlers only get exact URI matches unless `prefix` is set,
   * so a JWT refresh can never be mistaken for a summoner change.
   * @returns {() => void} unsubscribe
   */
  subscribe(apiPath, handler, { prefix = false } = {}) {
    let entries = this.subscriptions.get(apiPath);
    if (!entries) {
      entries = new Set();
      this.subscriptions.set(apiPath, entries);
      if (this.socket) this.socket.subscribe(apiPath);
    }
    const entry = { handler, prefix: !!prefix };
    entries.add(entry);
    return () => {
      const set = this.subscriptions.get(apiPath);
      if (!set) return;
      set.delete(entry);
      if (set.size === 0) {
        this.subscriptions.delete(apiPath);
        if (this.socket) this.socket.unsubscribe(apiPath);
      }
    };
  }

  // ------------------------------------------------------------ internals
  #schedule(delay) {
    if (!this.running) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.#tick().catch((error) => {
        this.lastError = error?.message || String(error);
        this.log("discovery tick failed", this.lastError);
        this.#schedule(LOCKFILE_POLL_MS);
      });
    }, delay);
    this.timer.unref?.();
  }

  async #tick() {
    if (!this.running || this.state !== "disconnected") return;
    // Escape hatch for tooling that must never touch a real client (visual smoke tests).
    if (process.env.SV_LCU_DISABLED === "1") return;
    const now = Date.now();
    const scanProcesses = now - this.lastProcessScanAt >= PROCESS_SCAN_EVERY_MS;
    if (scanProcesses) this.lastProcessScanAt = now;
    const credentials = await discoverCredentials({
      leaguePath: this.getLeaguePath() || "",
      lockfileOverride: this.lockfileOverride,
      scanProcesses,
    });
    if (!this.running || this.state !== "disconnected") return;
    if (!credentials) {
      this.#schedule(LOCKFILE_POLL_MS);
      return;
    }
    await this.#connect(credentials);
  }

  async #connect(credentials) {
    this.credentials = credentials;
    this.#setState("connecting", credentials.source);
    const attempt = ++this.connectAttempt;
    try {
      // Probe the HTTP API first: the lockfile appears before the server listens.
      await this.http.request({ port: credentials.port, password: credentials.password, path: PROBE_PATH, timeout: 5000 });
      if (attempt !== this.connectAttempt || !this.running) return;
      const socket = new LcuSocket(credentials, { tls: this.http.tlsOptions(), log: (m) => this.log(m) });
      for (const apiPath of this.subscriptions.keys()) socket.subscribe(apiPath);
      socket.on("event", (event) => this.#dispatch(event));
      socket.on("close", ({ code, intentional }) => {
        if (this.socket !== socket) return;
        if (!intentional) this.#lost(`socket closed (${code})`);
      });
      socket.on("error", (error) => this.log("socket error", error?.message || error));
      await socket.connect();
      if (attempt !== this.connectAttempt || !this.running) {
        socket.close();
        return;
      }
      this.socket = socket;
      this.failures = 0;
      this.lastError = null;
      this.connectedAt = Date.now();
      this.#setState("connected", credentials.source);
      this.#startLiveness();
    } catch (error) {
      if (attempt !== this.connectAttempt) return;
      this.failures += 1;
      this.lastError = error?.message || String(error);
      this.log(`connect attempt ${this.failures} failed: ${this.lastError}`);
      this.#teardownSocket();
      this.credentials = null;
      this.#setState("disconnected", "connect-failed");
      const backoff = RECONNECT_BACKOFF_MS[Math.min(this.failures - 1, RECONNECT_BACKOFF_MS.length - 1)];
      this.#schedule(backoff);
    }
  }

  #dispatch(event) {
    const uri = typeof event.uri === "string" ? event.uri : "";
    for (const [apiPath, entries] of this.subscriptions) {
      const exact = uri === apiPath;
      const child = !exact && uri.startsWith(`${apiPath}/`);
      if (!exact && !child) continue;
      for (const entry of entries) {
        if (child && !entry.prefix) continue;
        try {
          entry.handler({ data: event.data, eventType: event.eventType, uri });
        } catch (error) {
          this.log(`event handler for ${apiPath} threw`, error?.message || error);
        }
      }
    }
    this.emit("event", event);
  }

  #lost(reason) {
    if (this.state === "disconnected") return;
    this.log(`connection lost: ${reason}`);
    this.#stopLiveness();
    this.#teardownSocket();
    this.credentials = null;
    this.lastError = reason;
    this.#setState("disconnected", reason);
    this.#schedule(RECONNECT_BACKOFF_MS[0]);
  }

  #teardownSocket() {
    if (!this.socket) return;
    const socket = this.socket;
    this.socket = null;
    socket.removeAllListeners("event");
    socket.close();
  }

  #startLiveness() {
    this.#stopLiveness();
    this.livenessTimer = setInterval(() => {
      if (!this.credentials) return;
      if (this.credentials.pid && !isProcessAlive(this.credentials.pid)) {
        this.#lost("process exited");
      }
    }, LIVENESS_CHECK_MS);
    this.livenessTimer.unref?.();
  }

  #stopLiveness() {
    if (this.livenessTimer) clearInterval(this.livenessTimer);
    this.livenessTimer = null;
  }

  #setState(next, reason) {
    const previous = this.state;
    this.state = next;
    if (previous !== next) {
      if (next !== "connected") this.connectedAt = null;
      this.emit("state", { state: next, previous, reason });
      if (next === "connected") this.emit("connected");
      if (previous === "connected") this.emit("disconnected", reason);
    }
  }
}

module.exports = { LcuConnection };
