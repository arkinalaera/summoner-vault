/**
 * Visual smoke test: boots the real Electron main process against a throwaway
 * userData directory seeded with demo accounts, serves the built renderer
 * (dist/), and captures screenshots of every page.
 *
 * Usage: npm run build && npx electron scripts/screenshot.cjs [outDir]
 */
const { app, BrowserWindow } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const http = require("http");
const handler = require("serve-handler");

const outDir = process.argv[2] || path.join(process.cwd(), "screenshots");
fs.mkdirSync(outDir, { recursive: true });

const userData = path.join(os.tmpdir(), `summoner-vault-shots-${Date.now()}`);
fs.mkdirSync(userData, { recursive: true });
app.setPath("userData", userData);

// ---------------------------------------------------------------- seed data
const DD = "https://ddragon.leagueoflegends.com/cdn/14.24.1/img/profileicon";
const now = Date.now();
const day = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();

function history(days, startLp, tiers) {
  // tiers: [{tier, division, base}] progression; produce ~2 snapshots/day
  const out = [];
  let wins = 40;
  let losses = 35;
  let lp = startLp;
  for (let i = days * 2; i >= 0; i--) {
    const t = now - i * (day / 2);
    const idx = Math.min(tiers.length - 1, Math.floor(((days * 2 - i) / (days * 2)) * tiers.length));
    const step = Math.round((Math.random() - 0.42) * 40);
    lp = Math.max(0, Math.min(99, lp + step));
    if (step > 0) wins++;
    else losses++;
    out.push({ t: iso(t), tier: tiers[idx].tier, division: tiers[idx].division, lp, wins, losses });
  }
  return out;
}

const accounts = [
  {
    id: "acc-main",
    accountName: "Main",
    summonerName: "Nasus Enjoyer#EUW",
    region: "EUW",
    puuid: "puuid-main",
    summonerLevel: 312,
    rankTier: "Emerald",
    rankDivision: "II",
    gamesCount: 220,
    leaguePoints: 54,
    wins: 120,
    losses: 100,
    hotStreak: true,
    flexRankTier: "Gold",
    flexRankDivision: "I",
    flexGamesCount: 48,
    flexLeaguePoints: 12,
    flexWins: 25,
    flexLosses: 23,
    login: "nasus.enjoyer",
    password: "hunter2",
    iconUrl: `${DD}/4568.png`,
    tags: ["Main", "Duo"],
    notes: "Recovery email is the gmail one.",
    createdAt: iso(now - 60 * day),
    updatedAt: iso(now - 60_000),
    lastSyncedAt: iso(now - 60_000),
    lastPlayedAt: iso(now - 3 * 3_600_000),
    rankHistory: history(21, 20, [
      { tier: "Platinum", division: "I" },
      { tier: "Emerald", division: "IV" },
      { tier: "Emerald", division: "III" },
      { tier: "Emerald", division: "II" },
    ]),
    flexRankHistory: history(10, 50, [{ tier: "Gold", division: "I" }]),
  },
  {
    id: "acc-smurf",
    accountName: "Smurf",
    summonerName: "Faker Wannabe#KR1",
    region: "KR",
    puuid: "puuid-smurf",
    summonerLevel: 87,
    rankTier: "Diamond",
    rankDivision: "IV",
    gamesCount: 110,
    leaguePoints: 23,
    wins: 60,
    losses: 50,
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
    decayLastUpdated: iso(now - 3_600_000),
    rankHistory: history(14, 60, [
      { tier: "Emerald", division: "I" },
      { tier: "Diamond", division: "IV" },
    ]),
  },
  {
    id: "acc-flex",
    accountName: "Flex with friends",
    summonerName: "Flex Only#EUW",
    region: "EUW",
    puuid: "puuid-flex",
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
    decayLastUpdated: iso(now - 2 * day),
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
    const duration = 1500 + (i * 137) % 900;
    const cs = c.role === "UTILITY" ? 30 + i : 150 + (i * 13) % 120;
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
      damage: 14000 + (i * 1931) % 22000,
      damageTaken: 18000 + (i * 733) % 12000,
      visionScore: c.role === "UTILITY" ? 60 + i : 15 + (i % 20),
      killParticipation: Math.min(1, 0.45 + (i % 6) * 0.08),
      damageShare: Math.min(0.45, 0.18 + (i % 5) * 0.05),
      largestMultiKill: i % 9 === 0 ? 4 : i % 4 === 0 ? 3 : 1,
      pentaKills: 0,
      quadraKills: i % 9 === 0 ? 1 : 0,
      tripleKills: i % 4 === 0 ? 1 : 0,
      firstBlood: i % 6 === 0,
      duration,
      createdAt: now - (i + 1) * 5 * 3_600_000,
      endedAt: now - (i + 1) * 5 * 3_600_000 + duration * 1000,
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

const matches = [...makeMatches("puuid-main", 20), ...makeMatches("puuid-smurf", 12)];
const statsCache = {
  "puuid-main": {
    puuid: "puuid-main",
    fetchedAt: now - 60_000,
    matchIds: matches.filter((m) => m.puuid === "puuid-main").map((m) => m.matchId),
    mastery: [
      { championId: 75, championLevel: 42, championPoints: 612_000, championName: "Nasus", championKey: "Nasus" },
      { championId: 103, championLevel: 18, championPoints: 210_400, championName: "Ahri", championKey: "Ahri" },
      { championId: 238, championLevel: 12, championPoints: 140_000, championName: "Zed", championKey: "Zed" },
      { championId: 222, championLevel: 9, championPoints: 88_000, championName: "Jinx", championKey: "Jinx" },
      { championId: 412, championLevel: 7, championPoints: 60_000, championName: "Thresh", championKey: "Thresh" },
    ],
  },
  "puuid-smurf": {
    puuid: "puuid-smurf",
    fetchedAt: now - 60_000,
    matchIds: matches.filter((m) => m.puuid === "puuid-smurf").map((m) => m.matchId),
    mastery: [],
  },
};

fs.writeFileSync(path.join(userData, "accounts.json"), JSON.stringify(accounts, null, 2));
fs.writeFileSync(
  path.join(userData, "settings.json"),
  JSON.stringify(
    {
      leaguePath: "C:\\Riot Games\\Riot Client\\RiotClientServices.exe",
      autoAcceptEnabled: true,
      riotApiKey: "RGAPI-demo-key-for-screenshots",
      backgroundTheme: "dark",
      customBackgroundColor: "#0b0f1a",
      championSelect: { enabled: true, pickChampionId: 103, banChampionId: 238 },
    },
    null,
    2,
  ),
);

// ---------------------------------------------------------------- serve dist
const distPath = path.join(__dirname, "..", "dist");
if (!fs.existsSync(path.join(distPath, "index.html"))) {
  console.error("dist/ not found. Run `npm run build` first.");
  process.exit(1);
}
const PORT = 17399;
const server = http.createServer((req, res) => handler(req, res, { public: distPath, rewrites: [{ source: "**", destination: "/index.html" }] }));
server.listen(PORT, "127.0.0.1");
process.env.SV_RENDERER_URL = `http://127.0.0.1:${PORT}/`;

// Boot the real main process
require("../electron/main.cjs");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function shot(win, name) {
  let image = await win.webContents.capturePage();
  for (let attempt = 0; attempt < 5 && image.isEmpty(); attempt++) {
    // capturePage can return an empty image right after a resize/reload — retry
    await sleep(400);
    image = await win.webContents.capturePage();
  }
  const file = path.join(outDir, `${name}.png`);
  fs.writeFileSync(file, image.toPNG());
  console.log("saved", file, image.isEmpty() ? "(EMPTY)" : "");
}

async function scrollToBottom(win) {
  const info = await win.webContents.executeJavaScript(`
    (() => {
      const main = document.querySelector('main');
      if (!main) return null;
      main.scrollTop = main.scrollHeight;
      return { scrollHeight: main.scrollHeight, clientHeight: main.clientHeight, scrollTop: main.scrollTop };
    })()
  `);
  console.log("scroll", info);
  await sleep(700);
}

async function run() {
  let win = null;
  for (let i = 0; i < 50 && !win; i++) {
    win = BrowserWindow.getAllWindows()[0] || null;
    if (!win) await sleep(100);
  }
  if (!win) throw new Error("No window created");
  await new Promise((resolve) => (win.webContents.isLoading() ? win.webContents.once("did-finish-load", resolve) : resolve()));
  win.setSize(1600, 940);
  win.show();

  await win.webContents.executeJavaScript(`
    localStorage.setItem('onboarding-completed', 'true');
    localStorage.setItem('sv_welcome_dismissed', 'true');
    localStorage.setItem('sv_match_cache_v1', ${JSON.stringify(JSON.stringify(matches))});
    localStorage.setItem('sv_stats_cache_v1', ${JSON.stringify(JSON.stringify(statsCache))});
    location.reload();
  `);
  await new Promise((resolve) => win.webContents.once("did-finish-load", resolve));
  await sleep(2500);
  await shot(win, "01-accounts");

  // Expand the first account (overview tab)
  await win.webContents.executeJavaScript(`document.querySelector('[role="button"][aria-expanded]')?.click();`);
  await sleep(1500);
  await shot(win, "02-account-overview");

  for (const [tab, name] of [
    ["Champions", "03-account-champions"],
    ["Matches", "04-account-matches"],
    ["Rank history", "05-account-history"],
    ["Notes", "06-account-notes"],
  ]) {
    // Radix tabs activate on pointer down, not on click
    const info = await win.webContents.executeJavaScript(`
      (() => {
        const tabs = [...document.querySelectorAll('[role="tab"]')];
        const target = tabs.find(t => t.textContent.trim() === ${JSON.stringify(tab)});
        if (target) {
          target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
          target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
          target.click();
        }
        const expanded = document.querySelector('[role="button"][aria-expanded]')?.getAttribute('aria-expanded');
        return { tabs: tabs.length, found: !!target, expanded };
      })()
    `);
    console.log("tab", tab, info);
    await sleep(1200);
    await shot(win, name);
  }

  // Open the add dialog
  await win.webContents.executeJavaScript(`document.querySelector('[data-onboarding="add-account"]')?.click();`);
  await sleep(800);
  await shot(win, "07-add-dialog");
  await win.webContents.executeJavaScript(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));`);
  await sleep(500);

  // Insights
  await win.webContents.executeJavaScript(`document.querySelector('[data-onboarding="nav-insights"]')?.click();`);
  await sleep(1500);
  await shot(win, "08-insights");
  await scrollToBottom(win);
  await shot(win, "13-insights-bottom");

  // Settings
  await win.webContents.executeJavaScript(`document.querySelector('[data-onboarding="settings"]')?.click();`);
  await sleep(1200);
  await shot(win, "09-settings");
  await scrollToBottom(win);
  await shot(win, "14-settings-bottom");

  // Compact width
  win.setSize(1000, 720);
  await win.webContents.executeJavaScript(`document.querySelector('[data-onboarding="nav-accounts"]')?.click();`);
  await sleep(1500);
  await shot(win, "10-accounts-compact");

  // Onboarding tour (resize first so the reload settles at the final size)
  win.setSize(1600, 940);
  await sleep(800);
  await win.webContents.executeJavaScript(`localStorage.removeItem('onboarding-completed'); location.reload();`);
  await new Promise((resolve) => win.webContents.once("did-finish-load", resolve));
  await sleep(3000);
  const tourInfo = await win.webContents.executeJavaScript(`
    (() => {
      const el = document.querySelector('.onboarding-tooltip');
      if (!el) return { found: false, dialogs: document.querySelectorAll('[role="dialog"]').length };
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return { found: true, rect: { top: r.top, left: r.left, width: r.width, height: r.height }, opacity: cs.opacity, visibility: cs.visibility, display: cs.display, zIndex: cs.zIndex, bg: cs.backgroundColor, inner: window.innerWidth + 'x' + window.innerHeight };
    })()
  `);
  console.log("tour", JSON.stringify(tourInfo));
  await shot(win, "11-onboarding");

  // Empty state
  fs.writeFileSync(path.join(userData, "accounts.json"), "[]");
  await win.webContents.executeJavaScript(`localStorage.setItem('onboarding-completed', 'true'); location.reload();`);
  await new Promise((resolve) => win.webContents.once("did-finish-load", resolve));
  await sleep(2000);
  await shot(win, "12-empty");
}

app.whenReady().then(async () => {
  try {
    await run();
  } catch (error) {
    console.error("Screenshot run failed:", error);
    process.exitCode = 1;
  } finally {
    server.close();
    app.isQuitting = true;
    app.quit();
  }
});
