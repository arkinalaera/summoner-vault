/**
 * Read-only diagnostic of the League client connection, usable without Electron:
 * finds the credentials, checks the TLS mode (Riot root certificate vs fallback), reads the
 * region, the signed-in summoner and the gameflow phase, and listens to events for a moment.
 * Only GET requests are issued — nothing in the client is changed.
 *
 * Usage: node scripts/lcu-probe.cjs [--events 5]
 */
const { discoverCredentials } = require("../electron/lcu/credentials.cjs");
const { LcuHttp } = require("../electron/lcu/transport.cjs");
const { LcuSocket } = require("../electron/lcu/socket.cjs");
const { summonerSummary, normalizeRegion, gameflowSummary, rankedSummary } = require("../electron/lcu/normalize.cjs");

const eventSeconds = Number(process.argv[process.argv.indexOf("--events") + 1]) || 4;
const mask = (value) => (typeof value === "string" && value.length > 8 ? `${value.slice(0, 4)}…${value.slice(-4)}` : value);

async function main() {
  const credentials = await discoverCredentials({ leaguePath: process.env.SV_LEAGUE_PATH || "" });
  if (!credentials) {
    console.log("No League client found (lockfile or LeagueClientUx process).");
    return;
  }
  console.log(`credentials: source=${credentials.source} port=${credentials.port} pid=${credentials.pid}${credentials.lockfile ? ` lockfile=${credentials.lockfile}` : ""}`);

  const http = new LcuHttp({ log: (m) => console.log(`[tls] ${m}`) });
  const get = async (path) => {
    try {
      return { ok: true, data: await http.request({ port: credentials.port, password: credentials.password, path, timeout: 6000 }) };
    } catch (error) {
      return { ok: false, status: error.status, message: error.message, code: error.code };
    }
  };

  const locale = await get("/riotclient/region-locale");
  console.log(`tls mode after first request: ${http.mode}`);
  console.log("region-locale:", locale.ok ? `${locale.data.region} → ${normalizeRegion(locale.data.region)} (${locale.data.locale})` : `${locale.status || locale.code} ${locale.message}`);

  const summoner = await get("/lol-summoner/v1/current-summoner");
  if (summoner.ok) {
    const s = summonerSummary(summoner.data);
    console.log("summoner:", s ? `${s.riotId} · level ${s.summonerLevel} · icon ${s.profileIconId} · puuid ${mask(s.puuid)}` : "(no puuid in payload)");
  } else {
    console.log("summoner:", `${summoner.status || summoner.code} ${summoner.message} (not signed in?)`);
  }

  const phase = await get("/lol-gameflow/v1/gameflow-phase");
  console.log("gameflow-phase:", phase.ok ? phase.data : `${phase.status || phase.code} ${phase.message}`);
  const session = await get("/lol-gameflow/v1/session");
  if (session.ok) {
    const g = gameflowSummary(session.data);
    console.log("gameflow-session:", g ? `phase=${g.phase} queue=${g.queue ? `${g.queue.id} ${g.queue.name}` : "-"} custom=${g.isCustom} platform=${g.platformId} gameClientRunning=${g.gameClientRunning}` : "(empty)");
  } else {
    console.log("gameflow-session:", `${session.status || session.code} ${session.message}`);
  }

  for (const path of ["/lol-lobby/v2/lobby", "/lol-champ-select/v1/session", "/lol-matchmaking/v1/search", "/lol-end-of-game/v1/eog-stats-block", "/lol-patch/v1/products/league_of_legends/state"]) {
    const r = await get(path);
    console.log(`${path}:`, r.ok ? `200 (${Array.isArray(r.data) ? `${r.data.length} items` : typeof r.data === "object" && r.data ? `${Object.keys(r.data).length} keys` : r.data})` : `${r.status || r.code} ${r.message}`);
  }

  const ranked = await get("/lol-ranked/v1/current-ranked-stats");
  if (ranked.ok) {
    const r = rankedSummary(ranked.data);
    const fmt = (e) => (e && e.tier ? `${e.tier} ${e.division} ${e.leaguePoints} LP (${e.wins}W ${e.losses}L, decay ${e.decayDays} d)` : "unranked");
    console.log("ranked:", `solo ${fmt(r.solo)} · flex ${fmt(r.flex)}`);
  } else {
    console.log("ranked:", `${ranked.status || ranked.code} ${ranked.message}`);
  }

  console.log(`websocket: connecting (tls ${http.mode})…`);
  const socket = new LcuSocket(credentials, { tls: http.tlsOptions(), log: (m) => console.log(`[ws] ${m}`) });
  let events = 0;
  socket.on("event", (event) => {
    events += 1;
    if (events <= 5) console.log(`[ws] ${event.eventType} ${event.uri}`);
  });
  socket.subscribe("/lol-gameflow/v1/gameflow-phase");
  socket.subscribe("/lol-chat/v1/me");
  socket.subscribe("/lol-lobby/v2/lobby");
  socket.subscribe("*");
  try {
    await socket.connect();
    console.log(`websocket: open, listening ${eventSeconds}s for events…`);
    await new Promise((r) => setTimeout(r, eventSeconds * 1000));
    console.log(`websocket: ${events} event(s) received`);
  } catch (error) {
    console.log("websocket: failed —", error.message);
  } finally {
    socket.close();
    http.destroy();
  }
}

main().catch((error) => {
  console.error("probe failed:", error);
  process.exitCode = 1;
});
