/**
 * One-off actions on the League client (sign out, availability, decay lookups) built on the
 * shared LCU connection. Replaces the request helpers that used to live in ReadyCheckService.
 */
const { rankedSummary, summonerSummary } = require("../lcu/normalize.cjs");
const { legacyClientStatus } = require("../lcu/index.cjs");

class ClientActions {
  constructor(connection, session) {
    this.connection = connection;
    this.session = session;
  }

  getClientStatus() {
    return legacyClientStatus(this.session.getStatus());
  }

  #requireConnected() {
    if (!this.connection.isConnected()) throw new Error("League client not connected");
    if (this.connection.restricted) throw new Error("League client features are disabled in this region.");
  }

  /** Signs the current account out of the client (RSO session). */
  async logout() {
    this.#requireConnected();
    try {
      await this.connection.request({ method: "DELETE", path: "/lol-rso-auth/v1/session" });
    } catch (error) {
      if (error && error.status === 404) {
        throw new Error("This client version does not support signing out from here.");
      }
      throw error;
    }
    return { success: true };
  }

  /** status: "chat" | "away" | "offline" | "mobile" | "dnd" */
  async setAvailability(status) {
    this.#requireConnected();
    await this.connection.request({ method: "PUT", path: "/lol-chat/v1/me", body: { availability: status } });
    return { success: true, availability: status };
  }

  /** Diagnostics: raw answers of the ranked endpoints (Settings › Advanced). */
  async getRankedStats() {
    this.#requireConnected();
    const endpoints = ["/lol-ranked/v1/current-ranked-stats", "/lol-ranked/v1/eos-rewards", "/lol-ranked/v1/splits-config", "/lol-ranked/v2/tiers"];
    const results = {};
    for (const path of endpoints) {
      try {
        results[path] = await this.connection.request({ path });
      } catch (error) {
        results[path] = { error: error?.message || String(error) };
      }
    }
    return results;
  }

  async #currentRanked() {
    const raw = await this.connection.requestOrNull({ path: "/lol-ranked/v1/current-ranked-stats" });
    const ranked = rankedSummary(raw);
    // Answering "no decay" while the ranked plugin is still loading would erase a stored countdown.
    if (!ranked) throw new Error("The client has not loaded its ranked data yet. Try again in a moment.");
    return ranked;
  }

  async getDecayInfo() {
    this.#requireConnected();
    const ranked = await this.#currentRanked();
    return {
      soloDecayDays: ranked?.solo?.decayDays ?? -1,
      flexDecayDays: ranked?.flex?.decayDays ?? -1,
      soloDecayInMs: ranked?.solo?.decayInMs ?? -1,
      flexDecayInMs: ranked?.flex?.decayInMs ?? -1,
      timestamp: new Date().toISOString(),
    };
  }

  async getDecayInfoWithSummoner() {
    this.#requireConnected();
    const [summonerRaw, ranked] = await Promise.all([this.connection.request({ path: "/lol-summoner/v1/current-summoner" }), this.#currentRanked()]);
    const summoner = summonerSummary(summonerRaw) || {};
    return {
      gameName: summoner.gameName || "",
      tagLine: summoner.tagLine || "",
      summonerName: summoner.displayName || summoner.riotId || "",
      puuid: summoner.puuid || "",
      soloDecayDays: ranked?.solo?.decayDays ?? -1,
      flexDecayDays: ranked?.flex?.decayDays ?? -1,
      soloDecayInMs: ranked?.solo?.decayInMs ?? -1,
      flexDecayInMs: ranked?.flex?.decayInMs ?? -1,
      timestamp: new Date().toISOString(),
    };
  }
}

module.exports = { ClientActions };
