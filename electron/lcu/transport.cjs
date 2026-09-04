/**
 * HTTPS transport for the local Riot APIs (LCU on the lockfile port, Live Client Data on 2999).
 *
 * Both servers use a certificate issued by Riot's own root CA ("LoL Game Engineering
 * Certificate Authority", bundled as riotgames.pem). The chain is validated against that
 * CA while the host name check is skipped (the certificate is not issued for 127.0.0.1).
 * If validation ever fails — Riot rotating the CA, for instance — the transport falls back
 * to an unverified agent for the rest of the session and logs it once, so the app keeps
 * working exactly as it did before pinning was introduced.
 */
const fs = require("fs");
const https = require("https");
const path = require("path");

const TLS_ERROR_CODES = new Set([
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "CERT_HAS_EXPIRED",
  "CERT_NOT_YET_VALID",
  "CERT_UNTRUSTED",
  "UNABLE_TO_GET_ISSUER_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "CERT_SIGNATURE_FAILURE",
  "ERR_OSSL_UNSUPPORTED",
]);

class LcuError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "LcuError";
    this.status = details.status;
    this.body = details.body;
    this.code = details.code;
    this.method = details.method;
    this.path = details.path;
  }
}

function isTlsError(error) {
  if (!error) return false;
  if (error.code && TLS_ERROR_CODES.has(error.code)) return true;
  return /certificate|self.signed|altname/i.test(String(error.message || ""));
}

let cachedCertificate;
/** Riot's root certificate (PEM) bundled next to this file, or null when missing. */
function loadRiotCertificate() {
  if (cachedCertificate !== undefined) return cachedCertificate;
  try {
    cachedCertificate = fs.readFileSync(path.join(__dirname, "riotgames.pem"), "utf8");
  } catch {
    cachedCertificate = null;
  }
  return cachedCertificate;
}

function basicAuth(password) {
  return `Basic ${Buffer.from(`riot:${password}`).toString("base64")}`;
}

class LcuHttp {
  /**
   * @param {object} [options]
   * @param {string|null} [options.ca] PEM certificate; when null every connection is unverified
   * @param {(message:string)=>void} [options.log]
   */
  constructor({ ca = loadRiotCertificate(), log = () => {} } = {}) {
    this.log = log;
    this.ca = ca || null;
    this.secureAgent = this.ca
      ? new https.Agent({ ca: this.ca, rejectUnauthorized: true, checkServerIdentity: () => undefined, keepAlive: true, maxSockets: 8 })
      : null;
    this.insecureAgent = new https.Agent({ rejectUnauthorized: false, keepAlive: true, maxSockets: 8 });
    this.mode = this.secureAgent ? "verified" : "insecure";
  }

  /** TLS options usable by other clients (the WebSocket) so they follow the same trust decision. */
  tlsOptions() {
    if (this.mode === "verified" && this.ca) {
      return { ca: this.ca, rejectUnauthorized: true, checkServerIdentity: () => undefined };
    }
    return { rejectUnauthorized: false };
  }

  degradeToInsecure(reason) {
    if (this.mode === "insecure") return;
    this.mode = "insecure";
    this.log(`TLS validation against the Riot root certificate failed (${reason}); continuing without verification.`);
  }

  destroy() {
    this.secureAgent?.destroy();
    this.insecureAgent.destroy();
  }

  /**
   * Performs one request and parses the JSON response.
   * Resolves `undefined` on an empty body, throws LcuError on HTTP >= 400 or network failure.
   */
  async request({ port, password, method = "GET", path: requestPath, body, timeout = 10000, host = "127.0.0.1", headers: extraHeaders } = {}) {
    if (!port) throw new LcuError("No port to reach the League client.", { code: "NOT_CONNECTED", method, path: requestPath });
    const attempt = (agent) => this.#send({ agent, port, password, method, requestPath, body, timeout, host, extraHeaders });
    const agent = this.mode === "verified" ? this.secureAgent : this.insecureAgent;
    try {
      return await attempt(agent);
    } catch (error) {
      if (agent === this.secureAgent && isTlsError(error)) {
        this.degradeToInsecure(error.code || error.message);
        return attempt(this.insecureAgent);
      }
      throw error;
    }
  }

  #send({ agent, port, password, method, requestPath, body, timeout, host, extraHeaders }) {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const headers = { Accept: "application/json", ...(extraHeaders || {}) };
    if (password) headers.Authorization = basicAuth(password);
    if (payload !== undefined) {
      headers["Content-Type"] = "application/json";
      headers["Content-Length"] = Buffer.byteLength(payload);
    }
    return new Promise((resolve, reject) => {
      const req = https.request({ hostname: host, port, path: requestPath, method, agent, headers, timeout }, (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let parsed;
          if (text) {
            try {
              parsed = JSON.parse(text);
            } catch {
              parsed = text;
            }
          }
          if (res.statusCode && res.statusCode >= 400) {
            const message = (parsed && typeof parsed === "object" && parsed.message) || `${method} ${requestPath} failed (${res.statusCode})`;
            return reject(new LcuError(message, { status: res.statusCode, body: parsed, method, path: requestPath }));
          }
          resolve(parsed);
        });
      });
      req.on("timeout", () => {
        req.destroy(new LcuError(`${method} ${requestPath} timed out after ${timeout} ms`, { code: "ETIMEDOUT", method, path: requestPath }));
      });
      req.on("error", (error) => {
        if (error instanceof LcuError) return reject(error);
        reject(new LcuError(error.message || "Request failed", { code: error.code, method, path: requestPath }));
      });
      if (payload !== undefined) req.write(payload);
      req.end();
    });
  }
}

module.exports = { LcuHttp, LcuError, isTlsError, loadRiotCertificate, basicAuth };
