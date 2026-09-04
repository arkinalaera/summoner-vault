/**
 * WebSocket client for LCU events.
 *
 * The client speaks WAMP 1.0 over `wss://127.0.0.1:<port>/` (sub-protocol "wamp"):
 *   - subscribe:   [5, "OnJsonApiEvent_lol-gameflow_v1_gameflow-phase"]
 *   - unsubscribe: [6, "<same name>"]
 *   - event:       [8, "<name>", { data, eventType: "Create"|"Update"|"Delete", uri }]
 * Event names are the endpoint path with every "/" replaced by "_".
 */
const { EventEmitter } = require("events");
const WebSocket = require("ws");
const { basicAuth } = require("./transport.cjs");

const PING_INTERVAL_MS = 15000;
const PONG_TIMEOUT_MS = 10000;

function eventNameForPath(apiPath) {
  if (!apiPath || apiPath === "*") return "OnJsonApiEvent";
  return `OnJsonApiEvent${apiPath.replace(/\//g, "_")}`;
}

class LcuSocket extends EventEmitter {
  /**
   * @param {{port:number,password:string}} credentials
   * @param {{tls?:object,log?:(m:string)=>void}} [options]
   */
  constructor(credentials, { tls = { rejectUnauthorized: false }, log = () => {} } = {}) {
    super();
    this.credentials = credentials;
    this.tls = tls;
    this.log = log;
    this.ws = null;
    this.subscribed = new Set();
    this.pingTimer = null;
    this.pongTimer = null;
    this.closedByUs = false;
  }

  get isOpen() {
    return !!this.ws && this.ws.readyState === WebSocket.OPEN;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const url = `wss://127.0.0.1:${this.credentials.port}/`;
      let settled = false;
      const ws = new WebSocket(url, "wamp", {
        headers: { Authorization: basicAuth(this.credentials.password) },
        handshakeTimeout: 8000,
        ...this.tls,
      });
      this.ws = ws;
      ws.on("open", () => {
        settled = true;
        this.#startHeartbeat();
        for (const name of this.subscribed) ws.send(JSON.stringify([5, name]));
        this.emit("open");
        resolve();
      });
      ws.on("message", (raw) => this.#handleMessage(raw));
      ws.on("pong", () => {
        if (this.pongTimer) clearTimeout(this.pongTimer);
        this.pongTimer = null;
      });
      ws.on("error", (error) => {
        if (!settled) {
          settled = true;
          reject(error);
        }
        this.emit("error", error);
      });
      ws.on("close", (code, reason) => {
        this.#stopHeartbeat();
        if (this.ws === ws) this.ws = null;
        if (!settled) {
          settled = true;
          reject(new Error(`WebSocket closed during handshake (${code})`));
        }
        this.emit("close", { code, reason: reason ? reason.toString() : "", intentional: this.closedByUs });
      });
    });
  }

  subscribe(apiPath) {
    const name = eventNameForPath(apiPath);
    if (this.subscribed.has(name)) return;
    this.subscribed.add(name);
    if (this.isOpen) this.ws.send(JSON.stringify([5, name]));
  }

  unsubscribe(apiPath) {
    const name = eventNameForPath(apiPath);
    if (!this.subscribed.delete(name)) return;
    if (this.isOpen) this.ws.send(JSON.stringify([6, name]));
  }

  close() {
    this.closedByUs = true;
    this.#stopHeartbeat();
    if (this.ws) {
      try {
        this.ws.close(1000, "bye");
      } catch {
        /* ignore */
      }
      // Do not wait for the close handshake; the process may already be gone.
      const ws = this.ws;
      setTimeout(() => {
        try {
          ws.terminate();
        } catch {
          /* ignore */
        }
      }, 1000).unref?.();
    }
  }

  #handleMessage(raw) {
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!Array.isArray(message) || message[0] !== 8) return;
    const payload = message[2];
    if (!payload || typeof payload !== "object") return;
    this.emit("event", {
      event: message[1],
      uri: payload.uri,
      eventType: payload.eventType,
      data: payload.data,
    });
  }

  #startHeartbeat() {
    this.#stopHeartbeat();
    this.pingTimer = setInterval(() => {
      if (!this.isOpen) return;
      try {
        this.ws.ping();
      } catch {
        return;
      }
      if (this.pongTimer) clearTimeout(this.pongTimer);
      this.pongTimer = setTimeout(() => {
        this.log("WebSocket pong timeout — terminating");
        try {
          this.ws?.terminate();
        } catch {
          /* ignore */
        }
      }, PONG_TIMEOUT_MS);
    }, PING_INTERVAL_MS);
  }

  #stopHeartbeat() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.pongTimer) clearTimeout(this.pongTimer);
    this.pingTimer = null;
    this.pongTimer = null;
  }
}

module.exports = { LcuSocket, eventNameForPath };
