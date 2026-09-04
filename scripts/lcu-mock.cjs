/**
 * A fake League client for tests and screenshots.
 *
 * Emulates the parts of the LCU that Summoner Vault talks to: HTTPS REST with Basic auth,
 * the WAMP WebSocket ([5, name] subscribe / [8, name, {data, eventType, uri}] events), a
 * lockfile, and — optionally — the Live Client Data API port. Only the endpoints the app
 * uses are implemented; everything else answers 404 like the real client does.
 *
 * Usage (standalone):  node scripts/lcu-mock.cjs            → prints the lockfile path
 * Usage (in-process):  const { startMockLcu } = require("./lcu-mock.cjs")
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const https = require("https");
const { execFileSync } = require("child_process");
const { EventEmitter } = require("events");
const WebSocket = require("ws");
const { eventNameForPath } = require("../electron/lcu/socket.cjs");

function ensureCertificate(dir) {
  const key = path.join(dir, "mock-key.pem");
  const cert = path.join(dir, "mock-cert.pem");
  if (!fs.existsSync(key) || !fs.existsSync(cert)) {
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-subj", "/CN=127.0.0.1", "-days", "30"], { stdio: "ignore" });
  }
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
}

// ---------------------------------------------------------------- fixtures

const SUMMONER = {
  summonerId: 1001,
  accountId: 2001,
  displayName: "Nasus Enjoyer",
  internalName: "nasusenjoyer",
  profileIconId: 4568,
  summonerLevel: 312,
  puuid: "puuid-main",
  gameName: "Nasus Enjoyer",
  tagLine: "EUW",
  privacy: "PUBLIC",
};

const OTHERS = {
  "puuid-smurf": { summonerId: 1002, accountId: 2002, displayName: "Faker Wannabe", profileIconId: 5012, summonerLevel: 87, puuid: "puuid-smurf", gameName: "Faker Wannabe", tagLine: "KR1" },
  "puuid-flex": { summonerId: 1003, accountId: 2003, displayName: "Flex Only", profileIconId: 6296, summonerLevel: 540, puuid: "puuid-flex", gameName: "Flex Only", tagLine: "EUW" },
  "puuid-stranger": { summonerId: 1004, accountId: 2004, displayName: "Stranger", profileIconId: 29, summonerLevel: 77, puuid: "puuid-stranger", gameName: "Stranger", tagLine: "EUW" },
};

function rankedStats({ lp = 54, wins = 120, losses = 100, decay = 12 } = {}) {
  return {
    queueMap: {
      RANKED_SOLO_5x5: { queueType: "RANKED_SOLO_5x5", tier: "EMERALD", division: "II", leaguePoints: lp, wins, losses, isProvisional: false, provisionalGamesRemaining: 0, miniSeriesProgress: "", highestTier: "EMERALD", warnings: { daysUntilDecay: decay, timeUntilInactivityStatusChanges: decay * 86400000, demotionWarning: 0, displayDecayWarning: false } },
      RANKED_FLEX_SR: { queueType: "RANKED_FLEX_SR", tier: "GOLD", division: "I", leaguePoints: 12, wins: 25, losses: 23, isProvisional: false, warnings: { daysUntilDecay: -1 } },
    },
    highestCurrentSeasonReachedTierSR: "EMERALD",
  };
}

function member(puuid, name, tag, extra = {}) {
  return { puuid, summonerId: 1, summonerName: name, gameName: name, tagLine: tag, summonerIconId: 29, summonerLevel: 200, teamId: 100, isLeader: false, isBot: false, ready: true, firstPositionPreference: "UNSELECTED", secondPositionPreference: "UNSELECTED", ...extra };
}

const CUSTOM_LOBBY = {
  partyId: "party-1",
  partyType: "closed",
  canStartActivity: true,
  localMember: member("puuid-main", "Nasus Enjoyer", "EUW", { isLeader: true, summonerIconId: 4568, summonerLevel: 312 }),
  members: [
    member("puuid-main", "Nasus Enjoyer", "EUW", { isLeader: true, summonerIconId: 4568, summonerLevel: 312, teamId: 100 }),
    member("puuid-smurf", "Faker Wannabe", "KR1", { summonerIconId: 5012, summonerLevel: 87, teamId: 100 }),
    member("puuid-flex", "Flex Only", "EUW", { summonerIconId: 6296, summonerLevel: 540, teamId: 200 }),
    member("puuid-stranger", "Stranger", "EUW", { teamId: 200 }),
  ],
  invitations: [],
  gameConfig: {
    isCustom: true,
    customLobbyName: "Friday scrim",
    queueId: 0,
    gameMode: "CLASSIC",
    mapId: 11,
    pickType: "TournamentPickMode",
    maxTeamSize: 5,
    maxLobbySize: 10,
    customTeam100: [member("puuid-main", "Nasus Enjoyer", "EUW", { isLeader: true, summonerIconId: 4568, summonerLevel: 312, teamId: 100 }), member("puuid-smurf", "Faker Wannabe", "KR1", { summonerIconId: 5012, summonerLevel: 87, teamId: 100 })],
    customTeam200: [
      member("puuid-flex", "Flex Only", "EUW", { summonerIconId: 6296, summonerLevel: 540, teamId: 200 }),
      member("puuid-stranger", "Stranger", "EUW", { teamId: 200 }),
      { isBot: true, botChampionId: 1, botDifficulty: "MEDIUM", teamId: 200, summonerName: "Annie Bot" },
    ],
    customSpectators: [],
  },
};

const RANKED_LOBBY = {
  partyId: "party-2",
  partyType: "open",
  canStartActivity: true,
  localMember: member("puuid-main", "Nasus Enjoyer", "EUW", { isLeader: true, summonerIconId: 4568, summonerLevel: 312, firstPositionPreference: "MIDDLE", secondPositionPreference: "TOP" }),
  members: [
    member("puuid-main", "Nasus Enjoyer", "EUW", { isLeader: true, summonerIconId: 4568, summonerLevel: 312, firstPositionPreference: "MIDDLE", secondPositionPreference: "TOP" }),
    member("puuid-flex", "Flex Only", "EUW", { summonerIconId: 6296, summonerLevel: 540, firstPositionPreference: "UTILITY", secondPositionPreference: "FILL" }),
  ],
  invitations: [],
  gameConfig: { isCustom: false, queueId: 440, gameMode: "CLASSIC", mapId: 11, pickType: "", maxTeamSize: 5, maxLobbySize: 5 },
};

const CHAMP_SELECT = {
  gameId: 7000001,
  queueId: 440,
  isCustomGame: false,
  localPlayerCellId: 2,
  timer: { phase: "BAN_PICK", adjustedTimeLeftInPhase: 27000, totalTimeInPhase: 30000, isInfinite: false, internalNowInEpochMs: Date.now() },
  myTeam: [
    { cellId: 0, championId: 75, championPickIntent: 0, assignedPosition: "top", team: 1, nameVisibilityType: "HIDDEN", obfuscatedPuuid: "x1" },
    { cellId: 1, championId: 0, championPickIntent: 64, assignedPosition: "jungle", team: 1, nameVisibilityType: "HIDDEN", obfuscatedPuuid: "x2" },
    { cellId: 2, championId: 103, championPickIntent: 0, assignedPosition: "middle", team: 1, nameVisibilityType: "VISIBLE", gameName: "Nasus Enjoyer", tagLine: "EUW", puuid: "puuid-main", summonerId: 1001, spell1Id: 4, spell2Id: 14 },
    { cellId: 3, championId: 222, championPickIntent: 0, assignedPosition: "bottom", team: 1, nameVisibilityType: "HIDDEN", obfuscatedPuuid: "x3" },
    { cellId: 4, championId: 412, championPickIntent: 0, assignedPosition: "utility", team: 1, nameVisibilityType: "VISIBLE", gameName: "Flex Only", tagLine: "EUW", puuid: "puuid-flex", summonerId: 1003 },
  ],
  theirTeam: [
    { cellId: 5, championId: 238, team: 2 },
    { cellId: 6, championId: 0, team: 2 },
    { cellId: 7, championId: 0, team: 2 },
    { cellId: 8, championId: 0, team: 2 },
    { cellId: 9, championId: 0, team: 2 },
  ],
  actions: [[{ id: 12, actorCellId: 2, championId: 103, type: "pick", completed: false, isInProgress: true, isAllyAction: true }]],
  bans: { myTeamBans: [157, 350], theirTeamBans: [11], numBans: 10 },
};

/** The queues the client lists, regular and custom, the way `/lol-game-queues/v1/queues` reports them. */
const QUEUE_INFO = {
  420: { id: 420, name: "Ranked Solo/Duo", category: "PvP", gameMode: "CLASSIC", mapId: 11, isRanked: true, isCustom: false, type: "RANKED_SOLO_5x5", queueAvailability: "Available", showPositionSelector: true },
  440: { id: 440, name: "Ranked Flex", category: "PvP", gameMode: "CLASSIC", mapId: 11, isRanked: true, isCustom: false, type: "RANKED_FLEX_SR", queueAvailability: "Available", showPositionSelector: true },
  400: { id: 400, name: "Draft Pick", category: "PvP", gameMode: "CLASSIC", mapId: 11, isRanked: false, isCustom: false, type: "NORMAL_5x5_DRAFT", queueAvailability: "Available", showPositionSelector: true },
  480: { id: 480, name: "Swiftplay", category: "PvP", gameMode: "CLASSIC", mapId: 11, isRanked: false, isCustom: false, type: "SWIFTPLAY", queueAvailability: "Available", showPositionSelector: false },
  430: { id: 430, name: "Blind Pick", category: "PvP", gameMode: "CLASSIC", mapId: 11, isRanked: false, isCustom: false, type: "NORMAL", queueAvailability: "PlatformDisabled", showPositionSelector: false },
  450: { id: 450, name: "ARAM", category: "PvP", gameMode: "ARAM", mapId: 12, isRanked: false, isCustom: false, type: "ARAM_UNRANKED_5x5", queueAvailability: "Available", showPositionSelector: false },
  3100: { id: 3100, name: "Custom (Blind pick)", category: "Custom", gameMode: "CLASSIC", mapId: 11, isRanked: false, isCustom: true, type: "CUSTOM", queueAvailability: "Available" },
  3110: { id: 3110, name: "Custom (Draft pick)", category: "Custom", gameMode: "CLASSIC", mapId: 11, isRanked: false, isCustom: true, type: "CUSTOM", queueAvailability: "Available" },
  3120: { id: 3120, name: "Custom (All random)", category: "Custom", gameMode: "CLASSIC", mapId: 11, isRanked: false, isCustom: true, type: "CUSTOM", queueAvailability: "Available" },
  3130: { id: 3130, name: "Custom (Tournament draft)", category: "Custom", gameMode: "CLASSIC", mapId: 11, isRanked: false, isCustom: true, type: "CUSTOM", queueAvailability: "Available" },
};
const QUEUE_LIST = Object.values(QUEUE_INFO);

function eogPlayer(puuid, name, tag, championId, championName, teamId, position, stats, extra = {}) {
  return {
    puuid,
    summonerId: 1,
    riotIdGameName: name,
    riotIdTagLine: tag,
    summonerName: name,
    championId,
    championName,
    teamId,
    detectedTeamPosition: position,
    selectedPosition: position,
    level: 18,
    items: [3157, 3089, 3020, 4645, 3135, 3165, 3363],
    spell1Id: 4,
    spell2Id: 14,
    profileIconId: 29,
    isLocalPlayer: false,
    botPlayer: false,
    stats: { CHAMPIONS_KILLED: 0, NUM_DEATHS: 0, ASSISTS: 0, MINIONS_KILLED: 150, NEUTRAL_MINIONS_KILLED: 0, GOLD_EARNED: 11000, TOTAL_DAMAGE_DEALT_TO_CHAMPIONS: 15000, TOTAL_DAMAGE_TAKEN: 14000, VISION_SCORE: 20, LARGEST_MULTI_KILL: 1, LEVEL: 18, ...stats },
    ...extra,
  };
}

function endOfGame({ gameId = 7000001, custom = true } = {}) {
  const winStats = { WIN: 1 };
  const loseStats = { LOSE: 1 };
  return {
    gameId,
    gameLength: 1834,
    gameMode: "CLASSIC",
    gameType: custom ? "CUSTOM_GAME" : "MATCHED_GAME",
    queueType: custom ? "CUSTOM" : "RANKED_FLEX_SR",
    queueId: custom ? 0 : 440,
    ranked: !custom,
    endOfGameTimestamp: Date.now(),
    gameEndedInEarlySurrender: false,
    teamEarlySurrendered: false,
    myTeamStatus: "WIN",
    localPlayer: eogPlayer("puuid-main", "Nasus Enjoyer", "EUW", 103, "Ahri", 100, "MIDDLE", { CHAMPIONS_KILLED: 10, NUM_DEATHS: 2, ASSISTS: 8, MINIONS_KILLED: 214, GOLD_EARNED: 15400, TOTAL_DAMAGE_DEALT_TO_CHAMPIONS: 31200, VISION_SCORE: 31, LARGEST_MULTI_KILL: 3, ...winStats }, { isLocalPlayer: true }),
    teams: [
      {
        teamId: 100,
        isWinningTeam: true,
        isPlayerTeam: true,
        players: [
          eogPlayer("puuid-main", "Nasus Enjoyer", "EUW", 103, "Ahri", 100, "MIDDLE", { CHAMPIONS_KILLED: 10, NUM_DEATHS: 2, ASSISTS: 8, MINIONS_KILLED: 214, GOLD_EARNED: 15400, TOTAL_DAMAGE_DEALT_TO_CHAMPIONS: 31200, VISION_SCORE: 31, LARGEST_MULTI_KILL: 3, ...winStats }, { isLocalPlayer: true }),
          eogPlayer("puuid-smurf", "Faker Wannabe", "KR1", 64, "Lee Sin", 100, "JUNGLE", { CHAMPIONS_KILLED: 6, NUM_DEATHS: 4, ASSISTS: 11, NEUTRAL_MINIONS_KILLED: 140, MINIONS_KILLED: 20, ...winStats }),
          eogPlayer("puuid-t1", "Top Laner", "EUW", 75, "Nasus", 100, "TOP", { CHAMPIONS_KILLED: 3, NUM_DEATHS: 5, ASSISTS: 6, ...winStats }),
          eogPlayer("puuid-t2", "Marksman", "EUW", 222, "Jinx", 100, "BOTTOM", { CHAMPIONS_KILLED: 7, NUM_DEATHS: 3, ASSISTS: 9, ...winStats }),
          eogPlayer("puuid-t3", "Support", "EUW", 412, "Thresh", 100, "UTILITY", { CHAMPIONS_KILLED: 1, NUM_DEATHS: 6, ASSISTS: 20, VISION_SCORE: 78, MINIONS_KILLED: 30, ...winStats }),
        ],
      },
      {
        teamId: 200,
        isWinningTeam: false,
        isPlayerTeam: false,
        players: [
          eogPlayer("puuid-flex", "Flex Only", "EUW", 238, "Zed", 200, "MIDDLE", { CHAMPIONS_KILLED: 8, NUM_DEATHS: 6, ASSISTS: 2, ...loseStats }),
          eogPlayer("puuid-stranger", "Stranger", "EUW", 64, "Lee Sin", 200, "JUNGLE", { CHAMPIONS_KILLED: 4, NUM_DEATHS: 7, ASSISTS: 5, ...loseStats }),
          eogPlayer("puuid-e1", "Enemy Top", "EUW", 122, "Darius", 200, "TOP", { CHAMPIONS_KILLED: 3, NUM_DEATHS: 4, ASSISTS: 3, ...loseStats }),
          eogPlayer("puuid-e2", "Enemy Adc", "EUW", 51, "Caitlyn", 200, "BOTTOM", { CHAMPIONS_KILLED: 4, NUM_DEATHS: 5, ASSISTS: 4, ...loseStats }),
          eogPlayer("", "Annie Bot", "", 1, "Annie", 200, "UTILITY", { CHAMPIONS_KILLED: 1, NUM_DEATHS: 5, ASSISTS: 5, ...loseStats }, { botPlayer: true }),
        ],
      },
    ],
  };
}

function livePlayer(riotId, championName, team, kills, deaths, assists, cs, level, dead = false) {
  const [gameName, tag] = riotId.split("#");
  return { riotId, riotIdGameName: gameName, riotIdTagLine: tag || "", summonerName: gameName, championName, team, level, isDead: dead, respawnTimer: dead ? 18 : 0, scores: { kills, deaths, assists, creepScore: cs, wardScore: 12 } };
}

const LIVE = {
  gameStats: { gameMode: "CLASSIC", gameTime: 1023.4, mapName: "Map11", mapNumber: 11, mapTerrain: "Default" },
  activePlayerName: "Nasus Enjoyer#EUW",
  playerList: [
    livePlayer("Top Laner#EUW", "Nasus", "ORDER", 1, 2, 3, 120, 11),
    livePlayer("Faker Wannabe#KR1", "Lee Sin", "ORDER", 4, 1, 6, 80, 11),
    livePlayer("Nasus Enjoyer#EUW", "Ahri", "ORDER", 6, 1, 4, 145, 12),
    livePlayer("Marksman#EUW", "Jinx", "ORDER", 3, 2, 5, 150, 11),
    livePlayer("Support#EUW", "Thresh", "ORDER", 0, 3, 11, 20, 10),
    livePlayer("Enemy Top#EUW", "Darius", "CHAOS", 2, 1, 1, 110, 11),
    livePlayer("Stranger#EUW", "Lee Sin", "CHAOS", 2, 4, 3, 70, 10, true),
    livePlayer("Flex Only#EUW", "Zed", "CHAOS", 3, 5, 1, 130, 11),
    livePlayer("Enemy Adc#EUW", "Caitlyn", "CHAOS", 2, 2, 2, 140, 10),
    livePlayer("Annie Bot", "Annie", "CHAOS", 0, 2, 4, 25, 9),
  ],
};

// ---------------------------------------------------------------- server

class MockLcu extends EventEmitter {
  constructor({ password = "mock-remoting-token", dir = fs.mkdtempSync(path.join(os.tmpdir(), "sv-lcu-mock-")), region = "EUW", locale = "en_GB" } = {}) {
    super();
    this.password = password;
    this.dir = dir;
    this.port = 0;
    this.livePort = 0;
    this.server = null;
    this.liveServer = null;
    this.wss = null;
    this.lockfile = path.join(dir, "lockfile");
    this.clients = new Set();
    this.log = [];
    this.state = {
      regionLocale: { region, locale, webRegion: region.toLowerCase(), webLanguage: locale.split("_")[0] },
      summoner: { ...SUMMONER },
      login: { state: "SUCCEEDED", puuid: SUMMONER.puuid, connected: true },
      patch: { action: "Idle", isUpToDate: true, isUpdateAvailable: false, percentPatched: 100 },
      phase: "None",
      gameflowSession: null,
      lobby: null,
      champSelect: null,
      search: null,
      readyCheck: null,
      eog: null,
      masteryUpdate: null,
      ranked: rankedStats(),
      rankedByPuuid: { "puuid-smurf": rankedStats({ lp: 23, wins: 60, losses: 50, decay: 4 }), "puuid-flex": rankedStats({ lp: 71, wins: 7, losses: 5, decay: -1 }) },
      matches: [],
      // The lobby's chat room: the real client only creates it once someone else joins.
      conversations: [],
      messages: [],
      // Queue autopilot: role preferences, the client's pickable / bannable lists, every write received
      positions: null,
      pickable: null,
      bannable: null,
      writes: [],
    };
  }

  // ---------------- lifecycle
  async start({ port = 0, livePort = 0 } = {}) {
    const tls = ensureCertificate(this.dir);
    this.server = https.createServer(tls, (req, res) => this.#handle(req, res));
    this.wss = new WebSocket.Server({ server: this.server, handleProtocols: (protocols) => (protocols.has("wamp") ? "wamp" : false) });
    this.wss.on("connection", (ws, req) => {
      if (!this.#authorized(req)) {
        ws.close(4401, "unauthorized");
        return;
      }
      const client = { ws, subscriptions: new Set() };
      this.clients.add(client);
      ws.on("message", (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (Array.isArray(msg) && msg[0] === 5) client.subscriptions.add(String(msg[1]));
          if (Array.isArray(msg) && msg[0] === 6) client.subscriptions.delete(String(msg[1]));
        } catch {
          /* ignore */
        }
      });
      ws.on("close", () => this.clients.delete(client));
    });
    await new Promise((resolve) => this.server.listen(port, "127.0.0.1", resolve));
    this.port = this.server.address().port;
    fs.writeFileSync(this.lockfile, `LeagueClient:${process.pid}:${this.port}:${this.password}:https`);

    this.liveServer = https.createServer(tls, (req, res) => this.#handleLive(req, res));
    await new Promise((resolve, reject) => {
      this.liveServer.once("error", reject);
      this.liveServer.listen(livePort, "127.0.0.1", () => resolve());
    }).catch(() => {
      this.liveServer = null;
    });
    if (this.liveServer) this.livePort = this.liveServer.address().port;
    return this;
  }

  async close() {
    for (const client of this.clients) {
      try {
        client.ws.terminate();
      } catch {
        /* ignore */
      }
    }
    this.clients.clear();
    await new Promise((resolve) => (this.wss ? this.wss.close(() => resolve()) : resolve()));
    await new Promise((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
    await new Promise((resolve) => (this.liveServer ? this.liveServer.close(() => resolve()) : resolve()));
    try {
      fs.unlinkSync(this.lockfile);
    } catch {
      /* ignore */
    }
  }

  // ---------------- scenario helpers
  /**
   * Like the real client, an event is delivered to subscribers of the exact event name AND to
   * subscribers of any parent name (`OnJsonApiEvent_lol-summoner_v1_current-summoner` receives
   * `/lol-summoner/v1/current-summoner/jwt`), with the child's payload.
   */
  broadcast(uri, data, eventType = "Update") {
    const name = eventNameForPath(uri);
    const message = JSON.stringify([8, name, { data, eventType, uri }]);
    for (const client of this.clients) {
      const matches = [...client.subscriptions].some((sub) => sub === "OnJsonApiEvent" || sub === name || name.startsWith(`${sub}_`));
      if (!matches) continue;
      try {
        client.ws.send(message);
      } catch {
        /* ignore */
      }
    }
  }

  setSummoner(summoner) {
    this.state.summoner = summoner ? { ...summoner } : null;
    this.state.login = summoner ? { state: "SUCCEEDED", puuid: summoner.puuid, connected: true } : { state: "LOGGING_OUT" };
    this.broadcast("/lol-summoner/v1/current-summoner", this.state.summoner || {}, summoner ? "Update" : "Delete");
    this.broadcast("/lol-login/v1/session", this.state.login, "Update");
  }

  setPhase(phase, { gameId = 7000001, isCustom = false, queue = null } = {}) {
    this.state.phase = phase;
    const session = phase === "None" ? null : {
      phase,
      gameData: { gameId, isCustomGame: isCustom, queue: queue || (isCustom ? { id: 0, name: "Custom", category: "Custom", gameMode: "CLASSIC", isRanked: false, isCustom: true } : { id: 440, name: "Ranked Flex", category: "PvP", gameMode: "CLASSIC", isRanked: true, type: "RANKED_FLEX_SR" }), teamOne: [], teamTwo: [], playerChampionSelections: [] },
      map: { id: 11, name: "Summoner's Rift", platformId: "EUW1", gameMode: "CLASSIC" },
      gameClient: { running: phase === "InProgress" || phase === "GameStart", visible: phase === "InProgress" },
    };
    this.state.gameflowSession = session;
    this.broadcast("/lol-gameflow/v1/gameflow-phase", phase, "Update");
    if (session) this.broadcast("/lol-gameflow/v1/session", session, "Update");
  }

  setLobby(lobby) {
    this.state.lobby = lobby;
    this.broadcast("/lol-lobby/v2/lobby", lobby || {}, lobby ? "Update" : "Delete");
  }

  /**
   * Opens or closes the custom lobby's chat room, the way the real client does when the
   * first other player joins. Without it, `/lol-chat/v1/conversations` holds no customGame.
   */
  setLobbyChat(open, id = "custom-game-room@euw1.pvp.net") {
    this.state.conversations = open ? [{ id, type: "customGame", name: "Custom game", isMuted: false }] : [];
    this.broadcast("/lol-chat/v1/conversations", this.state.conversations, "Update");
  }

  /** Everything posted to the lobby chat so far, for assertions. */
  postedMessages() {
    return this.state.messages.map((m) => m.body);
  }

  /** Champion ids the client reports as pickable / bannable (null: the endpoint answers 404). */
  setPickable(ids) {
    this.state.pickable = ids;
  }

  setBannable(ids) {
    this.state.bannable = ids;
  }

  /** Every non-GET request received (method, path, body), for assertions. */
  writes() {
    return this.state.writes.map((w) => ({ ...w }));
  }

  /** The lobby the client opens for a regular queue, with the signed-in summoner as leader. */
  #queueLobby(queueId) {
    const q = QUEUE_INFO[queueId];
    const local = member("puuid-main", "Nasus Enjoyer", "EUW", { isLeader: true, summonerIconId: 4568, summonerLevel: 312 });
    return {
      partyId: "party-autopilot",
      localMember: local,
      members: [local],
      invitations: [],
      canStartActivity: true,
      gameConfig: { isCustom: false, queueId, gameMode: q.gameMode, mapId: q.mapId, pickType: "", maxTeamSize: 5, maxLobbySize: 5, showPositionSelector: !!q.showPositionSelector },
    };
  }

  setSearch(search) {
    this.state.search = search;
    this.broadcast("/lol-matchmaking/v1/search", search || {}, search ? "Update" : "Delete");
  }

  setReadyCheck(readyCheck) {
    this.state.readyCheck = readyCheck;
    this.broadcast("/lol-matchmaking/v1/ready-check", readyCheck || {}, readyCheck ? "Update" : "Delete");
  }

  setChampSelect(session) {
    this.state.champSelect = session;
    this.broadcast("/lol-champ-select/v1/session", session || {}, session ? "Update" : "Delete");
  }

  setEndOfGame(eog, { ranked, masteryUpdate } = {}) {
    this.state.eog = eog;
    if (ranked) this.state.ranked = ranked;
    if (masteryUpdate !== undefined) this.state.masteryUpdate = masteryUpdate;
    if (eog) this.broadcast("/lol-end-of-game/v1/eog-stats-block", eog, "Create");
  }

  // ---------------- http
  #authorized(req) {
    const header = req.headers.authorization || "";
    return header === `Basic ${Buffer.from(`riot:${this.password}`).toString("base64")}`;
  }

  #json(res, status, body) {
    const text = body === undefined ? "" : JSON.stringify(body);
    res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) });
    res.end(text);
  }

  #handle(req, res) {
    const url = new URL(req.url, "https://127.0.0.1");
    const p = url.pathname;
    this.log.push(`${req.method} ${p}`);
    if (!this.#authorized(req)) return this.#json(res, 401, { errorCode: "RPC_ERROR", message: "Unauthorized" });
    const s = this.state;
    const get = (value) => (value === null || value === undefined ? this.#json(res, 404, { errorCode: "RPC_ERROR", httpStatus: 404, message: "Not found" }) : this.#json(res, 200, value));

    if (req.method === "GET") {
      switch (true) {
        case p === "/riotclient/region-locale":
          return this.#json(res, 200, s.regionLocale);
        case p === "/lol-summoner/v1/current-summoner":
          return get(s.summoner);
        case p === "/lol-login/v1/session":
          return get(s.login);
        case p === "/lol-patch/v1/products/league_of_legends/state":
          return get(s.patch);
        case p === "/lol-gameflow/v1/gameflow-phase":
          return this.#json(res, 200, s.phase);
        case p === "/lol-gameflow/v1/session":
          return get(s.gameflowSession);
        case p === "/lol-lobby/v2/lobby":
          return get(s.lobby);
        case p === "/lol-champ-select/v1/session":
          return get(s.champSelect);
        case p === "/lol-matchmaking/v1/search":
          return get(s.search);
        case p === "/lol-matchmaking/v1/ready-check":
          return get(s.readyCheck);
        case p === "/lol-end-of-game/v1/eog-stats-block":
          return get(s.eog);
        case p === "/lol-end-of-game/v1/champion-mastery-updates":
          return get(s.masteryUpdate);
        case p === "/lol-chat/v1/conversations":
          return this.#json(res, 200, this.state.conversations);
        case p === "/lol-game-queues/v1/queues":
          return this.#json(res, 200, QUEUE_LIST);
        case p === "/lol-champ-select/v1/pickable-champion-ids":
          return get(s.pickable);
        case p === "/lol-champ-select/v1/bannable-champion-ids":
          return get(s.bannable);
        case p === "/lol-lobby/v2/lobby/matchmaking/search-state":
          return get(s.search ? { searchState: s.search.searchState, errors: [] } : null);
        case p === "/lol-ranked/v1/current-ranked-stats":
          return get(s.ranked);
        case p.startsWith("/lol-ranked/v1/ranked-stats/"):
          return get(s.rankedByPuuid[decodeURIComponent(p.split("/").pop())] || (decodeURIComponent(p.split("/").pop()) === s.summoner?.puuid ? s.ranked : null));
        case p.startsWith("/lol-summoner/v2/summoners/puuid/"): {
          const puuid = decodeURIComponent(p.split("/").pop());
          return get(puuid === s.summoner?.puuid ? s.summoner : OTHERS[puuid] || null);
        }
        case p === "/lol-summoner/v1/alias/lookup": {
          const gameName = (url.searchParams.get("gameName") || "").toLowerCase();
          const tagLine = (url.searchParams.get("tagLine") || "").toLowerCase();
          const all = [s.summoner, ...Object.values(OTHERS)].filter(Boolean);
          const found = all.find((x) => x.gameName.toLowerCase() === gameName && (!tagLine || x.tagLine.toLowerCase() === tagLine));
          return found ? this.#json(res, 200, { alias: { gameName: found.gameName, tagLine: found.tagLine }, puuid: found.puuid }) : this.#json(res, 404, { message: "not found" });
        }
        case /^\/lol-match-history\/v1\/products\/lol\/[^/]+\/matches$/.test(p):
          return this.#json(res, 200, { platformId: "EUW1", games: { gameIndexBegin: 0, gameIndexEnd: s.matches.length - 1, gameCount: s.matches.length, games: s.matches } });
        case p.startsWith("/lol-match-history/v1/games/"):
          return get(s.matches.find((g) => String(g.gameId) === p.split("/").pop()) || null);
        default:
          return this.#json(res, 404, { errorCode: "RPC_ERROR", httpStatus: 404, message: "Not found" });
      }
    }

    // Every write carries a JSON body (possibly empty): read it once, then dispatch.
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      let body = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        body = {};
      }
      this.#handleWrite(req, res, p, body && typeof body === "object" ? body : {});
    });
  }

  #handleWrite(req, res, p, body) {
    const s = this.state;
    const method = req.method;
    s.writes.push({ method, path: p, body });

    if (method === "POST" && /^\/lol-chat\/v1\/conversations\/[^/]+\/messages$/.test(p)) {
      const id = decodeURIComponent(p.split("/")[4]);
      if (!s.conversations.some((c) => c.id === id)) {
        return this.#json(res, 404, { errorCode: "RPC_ERROR", httpStatus: 404, message: "Conversation not found" });
      }
      const message = { id: String(s.messages.length + 1), type: "chat", body: String(body.body ?? ""), fromId: s.summoner?.puuid || "" };
      s.messages.push(message);
      return this.#json(res, 200, message);
    }

    if (method === "POST" && p === "/lol-matchmaking/v1/ready-check/accept") {
      if (s.readyCheck) {
        s.readyCheck = { ...s.readyCheck, playerResponse: "Accepted" };
        this.broadcast("/lol-matchmaking/v1/ready-check", s.readyCheck, "Update");
      }
      this.emit("accept");
      return this.#json(res, 204);
    }
    if (method === "POST" && p.startsWith("/lol-champion-mastery/v1/") && p.endsWith("/champion-mastery/top")) {
      return this.#json(res, 200, { masteries: [{ championId: 75, championLevel: 42, championPoints: 612000, lastPlayTime: Date.now() }, { championId: 103, championLevel: 18, championPoints: 210400 }] });
    }
    if (method === "POST" && (p === "/riotclient/ux-show" || p === "/riotclient/kill-and-restart-ux" || p === "/riotclient/ux-flash")) {
      this.emit(p);
      return this.#json(res, 204);
    }
    if (method === "PUT" && p === "/lol-chat/v1/me") {
      s.availability = String(body.availability || "chat");
      this.emit("availability", s.availability);
      return this.#json(res, 200, { availability: s.availability });
    }
    if (method === "DELETE" && p === "/lol-rso-auth/v1/session") {
      this.setSummoner(null);
      return this.#json(res, 204);
    }

    // ---- queue lobby (electron/lcu/queue.cjs)
    if (method === "POST" && p === "/lol-lobby/v2/lobby") {
      // The custom game flow keeps its former behaviour (no state change)
      if (body.customGameLobby) return this.#json(res, 204);
      const queueId = Number(body.queueId);
      if (!QUEUE_INFO[queueId] || QUEUE_INFO[queueId].queueAvailability !== "Available") {
        return this.#json(res, 400, { errorCode: "RPC_ERROR", httpStatus: 400, message: "INVALID_LOBBY" });
      }
      const lobby = this.#queueLobby(queueId);
      this.setLobby(lobby);
      this.setPhase("Lobby", { queue: QUEUE_INFO[queueId] });
      this.emit("lobby-created", queueId);
      return this.#json(res, 200, lobby);
    }
    if (method === "PUT" && p === "/lol-lobby/v2/lobby/members/localMember/position-preferences") {
      s.positions = { firstPreference: String(body.firstPreference || ""), secondPreference: String(body.secondPreference || "") };
      if (s.lobby && s.lobby.localMember) {
        s.lobby.localMember.firstPositionPreference = s.positions.firstPreference;
        s.lobby.localMember.secondPositionPreference = s.positions.secondPreference;
        this.setLobby(s.lobby);
      }
      this.emit("positions", s.positions);
      return this.#json(res, 204);
    }
    if (method === "POST" && p === "/lol-lobby/v2/lobby/matchmaking/search") {
      if (!s.lobby) return this.#json(res, 400, { errorCode: "RPC_ERROR", httpStatus: 400, message: "NO_LOBBY" });
      const queueId = s.lobby.gameConfig ? s.lobby.gameConfig.queueId : 0;
      this.setSearch({ queueId, searchState: "Searching", isCurrentlyInQueue: true, timeInQueue: 0, estimatedQueueTime: 60 });
      this.setPhase("Matchmaking", { queue: QUEUE_INFO[queueId] || null });
      this.emit("search", queueId);
      return this.#json(res, 204);
    }
    if (method === "DELETE" && p === "/lol-lobby/v2/lobby/matchmaking/search") {
      const queueId = s.lobby && s.lobby.gameConfig ? s.lobby.gameConfig.queueId : 0;
      this.setSearch(null);
      this.setPhase("Lobby", { queue: QUEUE_INFO[queueId] || null });
      this.emit("search-stopped");
      return this.#json(res, 204);
    }
    if (method === "POST" && p === "/lol-lobby/v2/play-again") {
      const queueId = s.lobby && s.lobby.gameConfig ? s.lobby.gameConfig.queueId : 0;
      s.eog = null;
      this.setPhase("Lobby", { queue: QUEUE_INFO[queueId] || null });
      this.emit("play-again");
      return this.#json(res, 204);
    }
    if (method === "DELETE" && p === "/lol-lobby/v2/lobby") {
      this.setLobby(null);
      this.setPhase("None");
      this.emit("lobby-left");
      return this.#json(res, 204);
    }

    // ---- champion select: the client applies the champion to the action
    const action = /^\/lol-champ-select\/v1\/session\/actions\/(\d+)(\/complete)?$/.exec(p);
    if (action && s.champSelect && (method === "PATCH" || method === "POST")) {
      const id = Number(action[1]);
      const complete = !!action[2] || !!body.completed;
      let applied = null;
      for (const group of s.champSelect.actions || []) {
        for (const a of group) {
          if (a.id !== id) continue;
          if (body.championId !== undefined) a.championId = Number(body.championId);
          if (complete) {
            a.completed = true;
            a.isInProgress = false;
          }
          applied = a;
        }
      }
      if (applied && complete && applied.type === "pick") {
        const local = (s.champSelect.myTeam || []).find((c) => c.cellId === s.champSelect.localPlayerCellId);
        if (local) local.championId = applied.championId;
      }
      this.setChampSelect(s.champSelect);
      this.emit("champ-select-action", { id, body, complete, type: applied ? applied.type : null });
      return this.#json(res, 204);
    }
    if (method === "PATCH" && p === "/lol-champ-select/v1/session/my-selection") {
      this.emit("my-selection", body);
      return this.#json(res, 204);
    }

    if (method === "PATCH" || method === "POST" || method === "PUT" || method === "DELETE") {
      return this.#json(res, 204);
    }
    return this.#json(res, 404, { message: "Not found" });
  }

  #handleLive(req, res) {
    const p = new URL(req.url, "https://127.0.0.1").pathname;
    if (this.state.phase !== "InProgress") return this.#json(res, 404, { message: "no game" });
    switch (p) {
      case "/liveclientdata/gamestats":
        return this.#json(res, 200, { ...LIVE.gameStats, gameTime: LIVE.gameStats.gameTime + (Date.now() % 100000) / 1000 });
      case "/liveclientdata/playerlist":
        return this.#json(res, 200, LIVE.playerList);
      case "/liveclientdata/activeplayername":
        return this.#json(res, 200, LIVE.activePlayerName);
      default:
        return this.#json(res, 404, { message: "Not found" });
    }
  }
}

async function startMockLcu(options = {}) {
  const mock = new MockLcu(options);
  await mock.start(options);
  return mock;
}

module.exports = { MockLcu, startMockLcu, fixtures: { SUMMONER, OTHERS, CUSTOM_LOBBY, RANKED_LOBBY, CHAMP_SELECT, QUEUE_INFO, endOfGame, rankedStats, LIVE } };

if (require.main === module) {
  startMockLcu().then((mock) => {
    console.log(`Mock LCU listening on https://127.0.0.1:${mock.port} (live data on ${mock.livePort || "n/a"})`);
    console.log(`lockfile: ${mock.lockfile}`);
    console.log("Set SV_LCU_LOCKFILE to that path before starting the app. Ctrl+C to stop.");
  });
}
