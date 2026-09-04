/**
 * Entry point of the League Client integration for the main process.
 * Creates the shared connection, the watchers, forwards their events to the renderer and
 * registers the `lcu:*` IPC handlers. Nothing here blocks the app when League is closed.
 */
const { LcuConnection } = require("./connection.cjs");
const { LcuError } = require("./transport.cjs");
const { SessionWatcher } = require("./session.cjs");
const { ActivityWatcher } = require("./activity.cjs");
const { EndOfGameWatcher } = require("./end-of-game.cjs");
const { LiveGameWatcher } = require("./live-game.cjs");
const { summonerSummary, rankedSummary, matchHistoryGameSummary } = require("./normalize.cjs");
const lobbyActions = require("./lobby.cjs");

const DEFAULT_LCU_SETTINGS = {
  captureGames: true,
  liveGame: true,
  notifyGameEnd: true,
};

const MAX_HISTORY_COUNT = 40;

/** How many match-detail lookups run at once when reading a history from the client. */
const MATCH_DETAIL_CONCURRENCY = 4;

/** The ranked plugin loads a moment after the summoner does; keep asking before giving up. */
const RANKED_RETRY_ATTEMPTS = 5;
const RANKED_RETRY_DELAY_MS = 2000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Legacy `lol:client-status` payload (kept for the existing renderer code paths). */
function legacyClientStatus(status) {
  const summoner = status.summoner;
  return {
    clientRunning: status.clientRunning,
    loggedIn: status.loggedIn,
    gameName: summoner?.gameName || "",
    tagLine: summoner?.tagLine || "",
    summonerName: summoner?.displayName || summoner?.riotId || "",
    puuid: summoner?.puuid,
    profileIconId: summoner?.profileIconId,
    summonerLevel: summoner?.summonerLevel,
    region: status.region,
    platformId: status.platformId,
    state: status.state,
    restricted: status.restricted,
    updatedAt: status.updatedAt,
  };
}

function decayPayload(summoner, ranked) {
  return {
    gameName: summoner.gameName || "",
    tagLine: summoner.tagLine || "",
    summonerName: summoner.displayName || summoner.riotId || "",
    puuid: summoner.puuid,
    soloDecayDays: ranked?.solo?.decayDays ?? -1,
    flexDecayDays: ranked?.flex?.decayDays ?? -1,
    soloDecayInMs: ranked?.solo?.decayInMs ?? -1,
    flexDecayInMs: ranked?.flex?.decayInMs ?? -1,
    timestamp: new Date().toISOString(),
  };
}

function sanitizeSettings(raw) {
  const input = raw && typeof raw === "object" ? raw : {};
  return {
    captureGames: input.captureGames !== false,
    liveGame: input.liveGame !== false,
    notifyGameEnd: input.notifyGameEnd !== false,
  };
}

/**
 * @param {object} deps
 * @param {import("electron").IpcMain} deps.ipcMain
 * @param {() => string} deps.getLeaguePath
 * @param {() => object} deps.getSettings   current `settings.lcu`
 * @param {(next:object) => Promise<void>} deps.saveSettings
 * @param {(channel:string, payload:unknown) => void} deps.send
 * @param {(...args:unknown[]) => void} [deps.log]
 */
function createLcu({ ipcMain, getLeaguePath, getSettings, saveSettings, send, log = (...args) => console.log("[LCU]", ...args) }) {
  const settings = () => sanitizeSettings(getSettings());
  const connection = new LcuConnection({ getLeaguePath, log, lockfileOverride: process.env.SV_LCU_LOCKFILE });
  const session = new SessionWatcher(connection, { log });
  const activity = new ActivityWatcher(connection, session, { log });
  const endOfGame = new EndOfGameWatcher(connection, activity, session, { isEnabled: () => settings().captureGames, log });
  const liveGame = new LiveGameWatcher(connection, activity, { isEnabled: () => settings().liveGame, log });

  /**
   * The session republishes its status on every reconciliation poll — every 20 s while the
   * client sits on its login screen, every minute once signed in — even when the answer is
   * identical. Forwarding those would hand the renderer a new status object each time and
   * re-render everything that watches the client for nothing, so only real changes go out.
   * `updatedAt` is excluded from the comparison: it moves on its own and no consumer reads it.
   */
  let lastStatusFingerprint = "";
  session.on("status", (status) => {
    const { updatedAt, ...rest } = status;
    const fingerprint = JSON.stringify(rest);
    if (fingerprint === lastStatusFingerprint) return;
    lastStatusFingerprint = fingerprint;
    send("lcu:status", status);
    send("lol:client-status", legacyClientStatus(status));
  });
  /** Ranked stats of the signed-in account, retried while the client is still loading them. */
  async function currentRankedWhenReady(puuid) {
    for (let attempt = 0; attempt < RANKED_RETRY_ATTEMPTS; attempt++) {
      if (!connection.isConnected() || connection.restricted) return null;
      // Another account signed in meanwhile: its decay is no longer the one to report.
      if (session.getStatus().summoner?.puuid !== puuid) return null;
      const ranked = rankedSummary(await connection.requestOrNull({ path: "/lol-ranked/v1/current-ranked-stats" }));
      if (ranked) return ranked;
      await sleep(RANKED_RETRY_DELAY_MS);
    }
    return null;
  }

  session.on("summoner", async ({ current }) => {
    if (!current) return;
    try {
      const ranked = await currentRankedWhenReady(current.puuid);
      // Publishing an empty reading would erase the stored countdown, so stay silent instead.
      if (!ranked) {
        log("decay lookup skipped: ranked data unavailable");
        return;
      }
      send("lol:decay-update", decayPayload(current, ranked));
    } catch (error) {
      log("decay lookup failed", error?.message || error);
    }
  });
  activity.on("activity", (payload) => send("lcu:activity", payload));
  endOfGame.on("game-ended", (payload) => send("lcu:game-ended", payload));
  liveGame.on("live", (payload) => send("lcu:live", payload));

  // ------------------------------------------------------------ helpers
  const requireConnected = () => {
    if (!connection.isConnected()) throw new LcuError("League client not connected", { code: "NOT_CONNECTED" });
    if (connection.restricted) throw new LcuError("League client features are disabled in this region", { code: "RESTRICTED" });
  };

  async function lookupSummoner({ gameName, tagLine }) {
    requireConnected();
    const name = String(gameName || "").trim();
    const tag = String(tagLine || "").trim();
    if (!name) throw new LcuError("A Riot ID is required", { code: "BAD_REQUEST" });
    const query = `gameName=${encodeURIComponent(name)}&tagLine=${encodeURIComponent(tag)}`;
    const status = session.getStatus();
    // Unknown Riot IDs (404) are a normal answer, not an error worth a stack trace.
    const alias = await connection.requestOrNull({ path: `/lol-summoner/v1/alias/lookup?${query}` });
    const puuid = alias && typeof alias === "object" ? String(alias.puuid || "") : "";
    if (!puuid) return { summoner: null, region: status.region, platformId: status.platformId };
    const raw = await connection.requestOrNull({ path: `/lol-summoner/v2/summoners/puuid/${encodeURIComponent(puuid)}` });
    return { summoner: summonerSummary(raw), region: status.region, platformId: status.platformId };
  }

  async function rankedStats({ puuid } = {}) {
    requireConnected();
    const status = session.getStatus();
    const current = status.summoner;
    const target = String(puuid || "").trim();
    const isCurrent = !target || (current && current.puuid === target);
    // Unknown or malformed PUUIDs (400/404) mean "the client cannot help", not a failure worth logging.
    const quiet = (options) =>
      connection.request(options).catch((error) => {
        if (error && (error.status === 400 || error.status === 404)) return null;
        throw error;
      });
    const [summonerRaw, rankedRaw] = await Promise.all([
      isCurrent ? quiet({ path: "/lol-summoner/v1/current-summoner" }) : quiet({ path: `/lol-summoner/v2/summoners/puuid/${encodeURIComponent(target)}` }),
      isCurrent ? quiet({ path: "/lol-ranked/v1/current-ranked-stats" }) : quiet({ path: `/lol-ranked/v1/ranked-stats/${encodeURIComponent(target)}` }),
    ]);
    return { summoner: summonerSummary(summonerRaw), ranked: rankedSummary(rankedRaw), region: status.region, platformId: status.platformId };
  }

  async function matchHistory({ puuid, count = 20 } = {}) {
    requireConnected();
    const target = String(puuid || "").trim();
    const limit = Math.max(1, Math.min(MAX_HISTORY_COUNT, Number(count) || 20));
    const listPath = target
      ? `/lol-match-history/v1/products/lol/${encodeURIComponent(target)}/matches?begIndex=0&endIndex=${limit - 1}`
      : `/lol-match-history/v1/products/lol/current-summoner/matches?begIndex=0&endIndex=${limit - 1}`;
    const list = await connection.request({ path: listPath, timeout: 20000 });
    const games = Array.isArray(list?.games?.games) ? list.games.games : Array.isArray(list?.games) ? list.games : [];
    const wanted = games.slice(0, limit).filter((game) => game && typeof game === "object" && game.gameId);

    // The list only carries the requested player's line; full details give every participant.
    // Those lookups are independent of each other, so a few run at a time instead of twenty
    // strictly sequential round trips — the cap keeps the burst polite to the client.
    const details = new Array(wanted.length).fill(null);
    let next = 0;
    const fetchDetails = async () => {
      for (;;) {
        const index = next++;
        if (index >= wanted.length) return;
        const gameId = wanted[index].gameId;
        try {
          details[index] = await connection.request({ path: `/lol-match-history/v1/games/${gameId}`, timeout: 15000 });
        } catch (error) {
          log(`match ${gameId} details unavailable`, error?.message || error);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(MATCH_DETAIL_CONCURRENCY, wanted.length) }, fetchDetails));

    const out = [];
    for (let i = 0; i < wanted.length; i++) {
      const summary = matchHistoryGameSummary(details[i] || wanted[i]);
      if (summary) out.push(summary);
    }
    const status = session.getStatus();
    return { games: out, platformId: status.platformId, region: status.region };
  }

  async function mastery({ puuid, count = 7 } = {}) {
    requireConnected();
    const target = String(puuid || session.getStatus().summoner?.puuid || "").trim();
    if (!target) throw new LcuError("No summoner to look up", { code: "BAD_REQUEST" });
    const raw = await connection.request({
      method: "POST",
      path: `/lol-champion-mastery/v1/${encodeURIComponent(target)}/champion-mastery/top`,
      body: Math.max(1, Math.min(30, Number(count) || 7)),
    });
    const list = Array.isArray(raw?.masteries) ? raw.masteries : Array.isArray(raw) ? raw : [];
    return list.map((m) => ({
      championId: Number(m?.championId) || 0,
      championLevel: Number(m?.championLevel) || 0,
      championPoints: Number(m?.championPoints) || 0,
      lastPlayTime: Number(m?.lastPlayTime) || undefined,
    }));
  }

  // ------------------------------------------------------------ ipc
  ipcMain.handle("lcu:status:get", async () => session.getStatus());
  ipcMain.handle("lcu:activity:get", async () => activity.get());
  ipcMain.handle("lcu:live:get", async () => liveGame.get());
  ipcMain.handle("lcu:last-game:get", async () => endOfGame.getLast());
  ipcMain.handle("lcu:settings:get", async () => settings());
  ipcMain.handle("lcu:settings:set", async (_event, patch) => {
    const next = sanitizeSettings({ ...settings(), ...(patch && typeof patch === "object" ? patch : {}) });
    await saveSettings(next);
    if (!next.liveGame) liveGame.end();
    return next;
  });
  ipcMain.handle("lcu:summoner:lookup", async (_event, payload) => lookupSummoner(payload || {}));
  ipcMain.handle("lcu:ranked-stats:get", async (_event, payload) => rankedStats(payload || {}));
  ipcMain.handle("lcu:match-history:get", async (_event, payload) => matchHistory(payload || {}));
  ipcMain.handle("lcu:mastery:get", async (_event, payload) => mastery(payload || {}));
  ipcMain.handle("lcu:client:show", async () => {
    requireConnected();
    await connection.request({ method: "POST", path: "/riotclient/ux-show" });
    return { success: true };
  });
  ipcMain.handle("lcu:client:restart-ux", async () => {
    requireConnected();
    await connection.request({ method: "POST", path: "/riotclient/kill-and-restart-ux" });
    return { success: true };
  });

  // Custom game lobby — the only writes the app makes to the client.
  ipcMain.handle("lcu:lobby:game-modes", async () => {
    requireConnected();
    return lobbyActions.availableGameModes(connection);
  });
  ipcMain.handle("lcu:lobby:create-custom", async (_event, payload) => {
    requireConnected();
    return lobbyActions.createCustomLobby(connection, payload || {});
  });
  ipcMain.handle("lcu:lobby:invite", async (_event, invitations) => {
    requireConnected();
    return lobbyActions.inviteToLobby(connection, invitations);
  });
  ipcMain.handle("lcu:lobby:announce", async (_event, text) => {
    requireConnected();
    return lobbyActions.announceTeams(connection, text);
  });
  ipcMain.handle("lcu:lobby:start-champ-select", async () => {
    requireConnected();
    return lobbyActions.startChampSelect(connection);
  });
  ipcMain.handle("lcu:lobby:leave", async () => {
    requireConnected();
    return lobbyActions.leaveLobby(connection);
  });

  return {
    connection,
    session,
    activity,
    endOfGame,
    liveGame,
    settings,
    start() {
      session.start();
      activity.start();
      endOfGame.start();
      liveGame.start();
      connection.start();
    },
    stop() {
      liveGame.stop();
      endOfGame.stop();
      activity.stop();
      session.stop();
      connection.stop();
      connection.http.destroy();
    },
  };
}

module.exports = { createLcu, DEFAULT_LCU_SETTINGS, legacyClientStatus, sanitizeSettings };
