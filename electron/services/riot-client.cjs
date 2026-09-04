/**
 * Minimal client for the Riot Client (launcher) local API — used only to press "Play" after a
 * one-click login, when the launcher does not start League of Legends by itself.
 *
 * The Riot Client exposes the same kind of local API as the League client: a lockfile in
 * `%LOCALAPPDATA%\Riot Games\Riot Client\Config\lockfile` (`Riot Client:<pid>:<port>:<pw>:https`),
 * Basic auth `riot:<pw>` and Riot's own root certificate (reused from the LCU transport).
 * It is not officially supported by Riot, so every response is read defensively.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { parseLockfile, isProcessAlive } = require("../lcu/credentials.cjs");
const { LcuHttp, LcuError } = require("../lcu/transport.cjs");

const LEAGUE_PRODUCT = "league_of_legends";

function riotClientLockfilePath(platform = process.platform) {
  if (platform === "win32") {
    return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Riot Games", "Riot Client", "Config", "lockfile");
  }
  if (platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support", "Riot Games", "Riot Client", "Config", "lockfile");
  }
  return path.join(os.homedir(), ".config", "Riot Games", "Riot Client", "Config", "lockfile");
}

/** Live Riot Client credentials, or null when the launcher is not running. */
async function discoverRiotClient() {
  let text;
  try {
    text = await fs.promises.readFile(riotClientLockfilePath(), "utf8");
  } catch {
    return null;
  }
  const parsed = parseLockfile(text);
  if (!parsed || !isProcessAlive(parsed.pid)) return null;
  return parsed;
}

class RiotClientApi {
  /**
   * @param {object} [options]
   * @param {LcuHttp} [options.http]
   * @param {() => Promise<{port:number,password:string}|null>} [options.discover] injectable for tests
   * @param {(...args:unknown[]) => void} [options.log]
   */
  constructor({ http, discover = discoverRiotClient, log = () => {} } = {}) {
    this.http = http || new LcuHttp({ log });
    this.discover = discover;
    this.log = log;
  }

  async isRunning() {
    return !!(await this.discover());
  }

  async request({ method = "GET", path: requestPath, body, timeout = 8000 } = {}) {
    const credentials = await this.discover();
    if (!credentials) throw new LcuError("Riot Client not running", { code: "NOT_RUNNING", method, path: requestPath });
    return this.http.request({ port: credentials.port, password: credentials.password, method, path: requestPath, body, timeout });
  }

  async requestOrNull(options) {
    try {
      const value = await this.request(options);
      return value === undefined ? null : value;
    } catch (error) {
      if (error && (error.status === 404 || error.status === 401 || error.code === "NOT_RUNNING")) return null;
      throw error;
    }
  }

  /** PUUID of the signed-in Riot account, or null when nobody is signed in yet. */
  async signedInPuuid() {
    const raw = await this.requestOrNull({ path: "/rso-auth/v1/authorization" });
    const subject = raw && typeof raw === "object" ? raw.subject || raw.sub : null;
    if (subject) return String(subject);
    // `/authorization` can lag behind `userinfo` right after a login; fall back to it.
    const info = await this.requestOrNull({ path: "/rso-auth/v1/authorization/userinfo" });
    const text = info && typeof info === "object" ? info.userInfo : typeof info === "string" ? info : null;
    if (!text) return null;
    try {
      const parsed = JSON.parse(text);
      return parsed && parsed.sub ? String(parsed.sub) : null;
    } catch {
      return null;
    }
  }

  /** Presses "Play": asks the launcher to start League. Returns the product session id. */
  async launchLeague({ patchline = "live" } = {}) {
    return this.request({ method: "POST", path: `/product-launcher/v1/products/${LEAGUE_PRODUCT}/patchlines/${patchline}`, timeout: 15000 });
  }

  /**
   * Polls until a Riot account is signed in.
   * @returns {Promise<string|null>} the PUUID, or null on timeout
   */
  async waitForSignIn({ timeoutMs = 90000, intervalMs = 1500 } = {}) {
    const start = Date.now();
    for (;;) {
      let puuid = null;
      try {
        puuid = await this.signedInPuuid();
      } catch (error) {
        this.log("authorization poll failed", error?.message || error);
      }
      if (puuid) return puuid;
      if (Date.now() - start > timeoutMs) return null;
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }
}

module.exports = { RiotClientApi, discoverRiotClient, riotClientLockfilePath, LEAGUE_PRODUCT };
