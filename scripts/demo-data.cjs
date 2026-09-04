/**
 * Demo vault used by the visual smoke tests (scripts/screenshot*.cjs).
 * Accounts, cached matches and settings written into a throwaway userData directory.
 *
 * Everything is deterministic (seeded walks, no Math.random) so two runs produce the same
 * screenshots. The main account's rank snapshots are placed three minutes after its ranked
 * games, the way the League client capture records them, so the LP-per-game attribution,
 * milestones and "today" figures have something to show.
 */
// The Riot API and the League client use different PUUID spaces for the same account:
// the vault stores the Riot id, scripts/lcu-mock.cjs answers with the client id ("puuid-main"…).
const RIOT = {
  main: "riot-puuid-main-0000000000000000000000000000000000000000000000000000000000",
  smurf: "riot-puuid-smurf-000000000000000000000000000000000000000000000000000000000",
  flex: "riot-puuid-flex-0000000000000000000000000000000000000000000000000000000000",
};

const DD = "https://ddragon.leagueoflegends.com/cdn/14.24.1/img/profileicon";
const now = Date.now();
const day = 86_400_000;
const hour = 3_600_000;
const minute = 60_000;
const iso = (ms) => new Date(ms).toISOString();

const TIERS = ["Iron", "Bronze", "Silver", "Gold", "Platinum", "Emerald", "Diamond", "Master"];
const DIVISIONS = ["IV", "III", "II", "I"];

/** Deterministic pseudo-random numbers in [0, 1). */
function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Applies one game to a rank state: LP moves, 100 LP promotes (with carry-over), below 0 demotes. */
function advance(state, win, amount) {
  const next = { ...state, lp: state.lp + (win ? amount : -amount), wins: state.wins + (win ? 1 : 0), losses: state.losses + (win ? 0 : 1) };
  if (next.lp >= 100) {
    const d = DIVISIONS.indexOf(next.division);
    if (d < DIVISIONS.length - 1) next.division = DIVISIONS[d + 1];
    else {
      next.tier = TIERS[Math.min(TIERS.length - 1, TIERS.indexOf(next.tier) + 1)];
      next.division = "IV";
    }
    next.lp -= 100;
  } else if (next.lp < 0) {
    const d = DIVISIONS.indexOf(next.division);
    if (d > 0) next.division = DIVISIONS[d - 1];
    else {
      next.tier = TIERS[Math.max(0, TIERS.indexOf(next.tier) - 1)];
      next.division = "I";
    }
    next.lp = 75;
  }
  return next;
}

function snapshotOf(t, state) {
  return { t: iso(t), tier: state.tier, division: state.division, lp: state.lp, wins: state.wins, losses: state.losses };
}

/** A seeded walk of ranked games between two instants, one snapshot per game. */
function walk({ start, from, to, seed, gamesPerDay = 2, winrate = 0.56 }) {
  const rnd = lcg(seed);
  const out = [];
  let state = { ...start };
  const step = day / gamesPerDay;
  for (let t = from; t <= to; t += step) {
    const win = rnd() < winrate;
    const amount = win ? 18 + Math.round(rnd() * 8) : 14 + Math.round(rnd() * 6);
    state = advance(state, win, amount);
    out.push(snapshotOf(t, state));
  }
  return { snapshots: out, state };
}

const CHAMPS = [
  { id: 103, name: "Ahri", key: "Ahri", role: "MIDDLE" },
  { id: 238, name: "Zed", key: "Zed", role: "MIDDLE" },
  { id: 75, name: "Nasus", key: "Nasus", role: "TOP" },
  { id: 222, name: "Jinx", key: "Jinx", role: "BOTTOM" },
  { id: 412, name: "Thresh", key: "Thresh", role: "UTILITY" },
  { id: 64, name: "Lee Sin", key: "LeeSin", role: "JUNGLE" },
];

function makeMatches(puuid, count) {
  const list = [];
  for (let i = 0; i < count; i++) {
    const c = CHAMPS[(i * 7 + 3) % CHAMPS.length];
    const win = i % 3 !== 1;
    const kills = win ? 6 + (i % 9) : 2 + (i % 4);
    const deaths = win ? 1 + (i % 4) : 5 + (i % 5);
    const assists = 4 + (i % 10);
    const duration = 1500 + ((i * 137) % 900);
    const cs = c.role === "UTILITY" ? 30 + i : 150 + ((i * 13) % 120);
    list.push({
      matchId: `EUW1_${900000 + i}`,
      puuid,
      queueId: i % 5 === 4 ? 450 : i % 4 === 3 ? 440 : 420,
      queueLabel: i % 5 === 4 ? "ARAM" : i % 4 === 3 ? "Ranked flex" : "Ranked solo",
      gameMode: i % 5 === 4 ? "ARAM" : "CLASSIC",
      ranked: i % 5 !== 4,
      championId: c.id,
      champion: c.name,
      championKey: c.key,
      role: i % 5 === 4 ? "UNKNOWN" : c.role,
      win,
      remake: false,
      kills,
      deaths,
      assists,
      cs,
      csPerMin: Math.round((cs / (duration / 60)) * 10) / 10,
      gold: 9000 + i * 310,
      damage: 14000 + ((i * 1931) % 22000),
      damageTaken: 18000 + ((i * 733) % 12000),
      visionScore: c.role === "UTILITY" ? 60 + i : 15 + (i % 20),
      killParticipation: Math.min(1, 0.45 + (i % 6) * 0.08),
      damageShare: Math.min(0.45, 0.18 + (i % 5) * 0.05),
      largestMultiKill: i % 9 === 0 ? 4 : i % 4 === 0 ? 3 : 1,
      pentaKills: 0,
      quadraKills: i % 9 === 0 ? 1 : 0,
      tripleKills: i % 4 === 0 ? 1 : 0,
      firstBlood: i % 6 === 0,
      duration,
      createdAt: now - (i + 1) * 5 * hour,
      endedAt: now - (i + 1) * 5 * hour + duration * 1000,
      teammates: [
        { name: i % 2 === 0 ? "Duo Partner#EUW" : `Random${i}#EUW`, championId: 64, champion: "Lee Sin" },
        { name: `Mate${i}#EUW`, championId: 412, champion: "Thresh" },
        { name: `Mate${i + 1}#EUW`, championId: 222, champion: "Jinx" },
        { name: `Mate${i + 2}#EUW`, championId: 75, champion: "Nasus" },
      ],
    });
  }
  return list;
}

const mainMatches = makeMatches(RIOT.main, 20);
const smurfMatches = makeMatches(RIOT.smurf, 12);
const matches = [...mainMatches, ...smurfMatches];

/**
 * Snapshots aligned on the account's cached games of one queue: one three minutes after
 * each game, except the games listed in `skip` (the app was closed: the next sync sees two
 * games at once, which is what a shared "group" attribution looks like).
 */
function alignedSnapshots(start, games, queueId, skip = new Set()) {
  const rnd = lcg(queueId);
  let state = { ...start };
  const out = [];
  const ranked = games.filter((m) => m.queueId === queueId).sort((a, b) => a.endedAt - b.endedAt);
  for (const m of ranked) {
    const amount = m.win ? 18 + Math.round(rnd() * 8) : 14 + Math.round(rnd() * 6);
    state = advance(state, m.win, amount);
    if (!skip.has(m.matchId)) out.push(snapshotOf(m.endedAt + 3 * minute, state));
  }
  return { snapshots: out, state };
}

// Main account: three weeks of seeded history, then snapshots aligned on the cached games.
const mainOlder = walk({ start: { tier: "Platinum", division: "II", lp: 40, wins: 96, losses: 84 }, from: now - 21 * day, to: now - 4.5 * day, seed: 7 });
const mainSoloAligned = alignedSnapshots(
  mainOlder.state,
  mainMatches,
  420,
  // Two games synced together, once: the second of the pair carries the group total
  new Set(["EUW1_900012"]),
);
const mainFlexOlder = walk({ start: { tier: "Gold", division: "II", lp: 30, wins: 20, losses: 19 }, from: now - 10 * day, to: now - 4.5 * day, seed: 11 });
const mainFlexAligned = alignedSnapshots(mainFlexOlder.state, mainMatches, 440);
const mainSolo = mainSoloAligned.state;
const mainFlex = mainFlexAligned.state;

// Smurf: hand-written fortnight with a promotion to Diamond and one day of decay.
const smurfHistory = [
  [14, "Emerald", "I", 60, 60, 50],
  [13, "Emerald", "I", 82, 61, 50],
  [12, "Diamond", "IV", 8, 62, 50],
  [11, "Diamond", "IV", 30, 63, 50],
  [10, "Diamond", "IV", 12, 63, 51],
  [9, "Diamond", "IV", 34, 64, 51],
  [8, "Diamond", "IV", 55, 65, 51],
  [7, "Diamond", "IV", 76, 66, 51],
  // No game for three days: the client took 75 LP away
  [4, "Diamond", "IV", 1, 66, 51],
  [3, "Diamond", "IV", 23, 67, 51],
].map(([daysAgo, tier, division, lp, wins, losses]) => ({ t: iso(now - daysAgo * day + 2 * hour), tier, division, lp, wins, losses }));
const smurfSolo = smurfHistory[smurfHistory.length - 1];

const accounts = [
  {
    id: "acc-main",
    accountName: "Main",
    summonerName: "Nasus Enjoyer#EUW",
    region: "EUW",
    puuid: RIOT.main,
    summonerLevel: 312,
    rankTier: mainSolo.tier,
    rankDivision: mainSolo.division,
    gamesCount: mainSolo.wins + mainSolo.losses,
    leaguePoints: mainSolo.lp,
    wins: mainSolo.wins,
    losses: mainSolo.losses,
    hotStreak: true,
    flexRankTier: mainFlex.tier,
    flexRankDivision: mainFlex.division,
    flexGamesCount: mainFlex.wins + mainFlex.losses,
    flexLeaguePoints: mainFlex.lp,
    flexWins: mainFlex.wins,
    flexLosses: mainFlex.losses,
    login: "nasus.enjoyer",
    password: "hunter2",
    iconUrl: `${DD}/4568.png`,
    tags: ["Main", "Duo"],
    notes: "Recovery email is the gmail one.",
    createdAt: iso(now - 60 * day),
    updatedAt: iso(now - 60_000),
    lastSyncedAt: iso(now - 60_000),
    lastPlayedAt: iso(now - 3 * hour),
    rankHistory: [...mainOlder.snapshots, ...mainSoloAligned.snapshots],
    flexRankHistory: [...mainFlexOlder.snapshots, ...mainFlexAligned.snapshots],
  },
  {
    id: "acc-smurf",
    accountName: "Smurf",
    summonerName: "Faker Wannabe#KR1",
    region: "KR",
    puuid: RIOT.smurf,
    summonerLevel: 87,
    rankTier: smurfSolo.tier,
    rankDivision: smurfSolo.division,
    gamesCount: smurfSolo.wins + smurfSolo.losses,
    leaguePoints: smurfSolo.lp,
    wins: smurfSolo.wins,
    losses: smurfSolo.losses,
    flexRankTier: "Unranked",
    flexGamesCount: 0,
    login: "faker.wannabe",
    password: "hunter2",
    iconUrl: `${DD}/5012.png`,
    tags: ["Smurf"],
    createdAt: iso(now - 30 * day),
    updatedAt: iso(now - 5 * 60_000),
    lastSyncedAt: iso(now - 5 * 60_000),
    soloDecayDays: 4,
    flexDecayDays: 12,
    soloDecayAt: iso(now + 4 * day - hour),
    flexDecayAt: iso(now + 12 * day - hour),
    decayLastUpdated: iso(now - hour),
    rankHistory: smurfHistory,
  },
  {
    id: "acc-flex",
    accountName: "Flex with friends",
    summonerName: "Flex Only#EUW",
    region: "EUW",
    puuid: RIOT.flex,
    summonerLevel: 540,
    rankTier: "Silver",
    rankDivision: "III",
    gamesCount: 12,
    leaguePoints: 71,
    wins: 7,
    losses: 5,
    flexRankTier: "Platinum",
    flexRankDivision: "II",
    flexGamesCount: 90,
    flexLeaguePoints: 40,
    flexWins: 50,
    flexLosses: 40,
    flexHotStreak: true,
    login: "flex.only",
    password: "hunter2",
    iconUrl: `${DD}/6296.png`,
    tags: ["Flex only", "Shared"],
    createdAt: iso(now - 200 * day),
    updatedAt: iso(now - 40 * 60_000),
    lastSyncedAt: iso(now - 40 * 60_000),
    soloDecayDays: 28,
    flexDecayDays: 24,
    decayLastUpdated: iso(now - 64 * day),
  },
  {
    id: "acc-iron",
    accountName: "",
    summonerName: "Iron Legend#EUW",
    region: "EUW",
    summonerLevel: 42,
    rankTier: "Iron",
    rankDivision: "IV",
    gamesCount: 25,
    leaguePoints: 0,
    wins: 5,
    losses: 20,
    flexRankTier: "Unranked",
    login: "iron.legend",
    password: "hunter2",
    iconUrl: `${DD}/29.png`,
    createdAt: iso(now - 3 * day),
    updatedAt: iso(now - 2 * day),
    lastSyncedAt: iso(now - 2 * day),
    lastSyncError: "Riot API key expired or invalid. Update it in Settings.",
  },
];

const statsCache = {
  [RIOT.main]: {
    puuid: RIOT.main,
    fetchedAt: now - 60_000,
    matchIds: mainMatches.map((m) => m.matchId),
    mastery: [
      { championId: 75, championLevel: 42, championPoints: 612_000, championName: "Nasus", championKey: "Nasus" },
      { championId: 103, championLevel: 18, championPoints: 210_400, championName: "Ahri", championKey: "Ahri" },
      { championId: 238, championLevel: 12, championPoints: 140_000, championName: "Zed", championKey: "Zed" },
      { championId: 222, championLevel: 9, championPoints: 88_000, championName: "Jinx", championKey: "Jinx" },
      { championId: 412, championLevel: 7, championPoints: 60_000, championName: "Thresh", championKey: "Thresh" },
    ],
  },
  [RIOT.smurf]: {
    puuid: RIOT.smurf,
    fetchedAt: now - 60_000,
    matchIds: smurfMatches.map((m) => m.matchId),
    mastery: [],
  },
};

const settings = {
  leaguePath: "C:\\Riot Games\\Riot Client\\RiotClientServices.exe",
  autoAcceptEnabled: true,
  riotApiKey: "RGAPI-demo-key-for-screenshots",
  backgroundTheme: "dark",
  customBackgroundColor: "#0b0f1a",
  championSelect: { enabled: true, pickChampionId: 103, banChampionId: 238 },
};

// A ten-player custom game roster for the Customs page.
const customPlayers = [
  { name: "Vex", riotId: "Vex#EUW", rating: 8, tier: "Diamond", div: "II", lp: 44, roles: ["MIDDLE"] },
  { name: "Rook", riotId: "Rook#EUW", rating: 7, tier: "Emerald", div: "I", lp: 12, roles: ["TOP"] },
  { name: "Nim", riotId: "Nim#EUW", rating: 6, tier: "Emerald", div: "IV", lp: 71, roles: ["JUNGLE", "TOP"] },
  { name: "Sable", riotId: "Sable#EUW", rating: 5, tier: "Platinum", div: "III", lp: 33, roles: ["BOTTOM"] },
  { name: "Pike", riotId: "Pike#EUW", rating: 4, tier: "Gold", div: "II", lp: 5, roles: ["UTILITY"] },
  { name: "Onyx", riotId: "Onyx#EUW", rating: 9, tier: "Master", div: undefined, lp: 210, roles: ["JUNGLE"] },
  { name: "Wisp", riotId: "Wisp#EUW", rating: 6, tier: "Emerald", div: "III", lp: 58, roles: ["MIDDLE", "BOTTOM"] },
  { name: "Bram", riotId: "Bram#EUW", rating: 5, tier: "Platinum", div: "I", lp: 80, roles: ["TOP"] },
  { name: "Quill", riotId: "Quill#EUW", rating: 4, tier: "Gold", div: "IV", lp: 19, roles: ["UTILITY", "JUNGLE"] },
  { name: "Fen", riotId: "Fen#EUW", rating: 3, tier: "Silver", div: "II", lp: 47, roles: [] },
];

const customs = {
  players: customPlayers.map((p, i) => ({
    id: `demo_${i}`,
    name: p.name,
    riotId: p.riotId,
    region: "EUW",
    rating: p.rating,
    ratingSource: "rank",
    roles: p.roles,
    summonerId: 1000 + i,
    lcuPuuid: `demo-lcu-puuid-${i}`,
    summonerLevel: 120 + i * 7,
    rankTier: p.tier,
    rankDivision: p.div,
    leaguePoints: p.lp,
    wins: 40 + i,
    losses: 30 + i,
    lookedUpAt: new Date(now - 3600_000).toISOString(),
  })),
  lobby: { name: "Friday night custom", password: "1234", queueId: 3130, spectatorPolicy: "AllAllowed", announceInChat: true },
  updatedAt: new Date(now).toISOString(),
};

module.exports = { accounts, matches, statsCache, settings, customs };
