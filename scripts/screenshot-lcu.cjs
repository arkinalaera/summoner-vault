/**
 * End-to-end check of the League client integration against the mock client
 * (scripts/lcu-mock.cjs): boots the real Electron main process with a throwaway
 * userData directory, walks through lobby → queue → ready check → champion select →
 * in game → end of game, and captures the sidebar at every step.
 *
 * Usage: npm run build && npx electron scripts/screenshot-lcu.cjs [outDir]
 */
const { app, BrowserWindow } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const http = require("http");
const handler = require("serve-handler");
const demo = require("./demo-data.cjs");
const { startMockLcu, fixtures } = require("./lcu-mock.cjs");

const outDir = process.argv[2] || path.join(process.cwd(), "screenshots", "lcu");
fs.mkdirSync(outDir, { recursive: true });

const userData = path.join(os.tmpdir(), `summoner-vault-lcu-shots-${Date.now()}`);
fs.mkdirSync(userData, { recursive: true });
app.setPath("userData", userData);
fs.writeFileSync(path.join(userData, "accounts.json"), JSON.stringify(demo.accounts, null, 2));
fs.writeFileSync(path.join(userData, "settings.json"), JSON.stringify({ ...demo.settings, lcu: { captureGames: true, liveGame: true, notifyGameEnd: false } }, null, 2));

// A ready-made customs roster, so the Customs tab can balance and open a lobby without typing.
const CUSTOM_ROLES = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"];
fs.writeFileSync(
  path.join(userData, "customs.json"),
  JSON.stringify(
    {
      players: Array.from({ length: 10 }, (_, i) => ({
        id: `cp_${i}`,
        name: `Player ${i + 1}`,
        riotId: `Player${i + 1}#EUW`,
        rating: 3 + (i % 6),
        ratingSource: "manual",
        roles: [CUSTOM_ROLES[i % 5]],
      })),
      lobby: { name: "Friday scrim", password: "", queueId: 3130, spectatorPolicy: "AllAllowed", announceInChat: true },
      updatedAt: new Date().toISOString(),
    },
    null,
    2,
  ),
);

const distPath = path.join(__dirname, "..", "dist");
if (!fs.existsSync(path.join(distPath, "index.html"))) {
  console.error("dist/ not found. Run `npm run build` first.");
  process.exit(1);
}
const PORT = 17398;
const server = http.createServer((req, res) => handler(req, res, { public: distPath, rewrites: [{ source: "**", destination: "/index.html" }] }));
server.listen(PORT, "127.0.0.1");
process.env.SV_RENDERER_URL = `http://127.0.0.1:${PORT}/`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
function check(condition, label) {
  console.log(`${condition ? "PASS" : "FAIL"} ${label}`);
  if (!condition) failures.push(label);
}

async function shot(win, name) {
  let image = await win.webContents.capturePage();
  for (let attempt = 0; attempt < 5 && image.isEmpty(); attempt++) {
    await sleep(400);
    image = await win.webContents.capturePage();
  }
  fs.writeFileSync(path.join(outDir, `${name}.png`), image.toPNG());
  console.log("saved", name);
}

async function sidebarText(win) {
  return win.webContents.executeJavaScript(`document.querySelector('aside')?.innerText || ''`);
}

async function run(mock) {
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
    localStorage.setItem('sv_match_cache_v1', ${JSON.stringify(JSON.stringify(demo.matches))});
    localStorage.setItem('sv_stats_cache_v1', ${JSON.stringify(JSON.stringify(demo.statsCache))});
    location.reload();
  `);
  await new Promise((resolve) => win.webContents.once("did-finish-load", resolve));

  // 1. connected & identified
  let text = "";
  let bodyText = "";
  for (let i = 0; i < 40 && !/Nasus Enjoyer#EUW/.test(text); i++) {
    await sleep(250);
    text = await sidebarText(win);
  }
  check(/Nasus Enjoyer#EUW/.test(text), "sidebar shows the signed-in Riot ID");
  check(/Main/.test(text) && /EUW/.test(text), "signed-in account matched to the vault with its region");
  check(/Refresh decay/i.test(text), "sidebar offers to re-read the decay of the signed-in account");
  await shot(win, "lcu-01-connected");

  // 1b. the signed-in account's row menu offers the same decay refresh
  const decayMenu = await win.webContents.executeJavaScript(`
    (async () => {
      const rows = [...document.querySelectorAll('[id^="account-"]')];
      const active = rows.find((r) => /Active/i.test(r.innerText));
      if (!active) return { row: false };
      const trigger = active.querySelector('[aria-label^="More actions"]');
      if (!trigger) return { row: true, trigger: false };
      trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
      trigger.click();
      await new Promise((r) => setTimeout(r, 400));
      const menu = document.querySelector('[role="menu"]');
      return { row: true, trigger: true, items: menu ? menu.innerText : "" };
    })()
  `);
  check(!!decayMenu.row && /Refresh decay/i.test(decayMenu.items || ""), "the signed-in account's menu offers Refresh decay");
  await win.webContents.executeJavaScript(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));`);
  await sleep(300);

  // 1c. Refreshing decay must recognise the signed-in account. Regression: the client and the
  // Riot API use different PUUID spaces, and a mismatch used to read as "not in your vault".
  const clicked = await win.webContents.executeJavaScript(`
    (() => {
      const b = [...document.querySelectorAll('aside button')].find((x) => /Refresh decay/i.test(x.textContent || ""));
      if (b) b.click();
      return !!b;
    })()
  `);
  await sleep(1800);
  bodyText = await win.webContents.executeJavaScript(`document.body.innerText`);
  check(clicked && !/not one of your accounts/i.test(bodyText), "refreshing decay recognises the signed-in account");

  // 2. custom lobby
  mock.setLobby(fixtures.CUSTOM_LOBBY);
  mock.setPhase("Lobby", { isCustom: true });
  await sleep(1200);
  text = await sidebarText(win);
  // innerText applies text-transform, so labels styled upper-case must be matched case-insensitively
  check(/In lobby/i.test(text) && /Friday scrim/.test(text), "custom lobby name and phase");
  check(/Blue side/i.test(text) && /Red side/i.test(text), "custom teams are listed");
  check(/Faker Wannabe#KR1/.test(text) && /Flex Only#EUW/.test(text) && /Stranger#EUW/.test(text), "lobby members are listed");
  check((text.match(/\bVault\b/gi) || []).length >= 4, "vault accounts in the lobby are badged (wordmark + 3 badges)");
  check(/Bot · medium/i.test(text), "bots are shown");
  await shot(win, "lcu-02-custom-lobby");

  // 3. ranked lobby + queue
  mock.setLobby(fixtures.RANKED_LOBBY);
  mock.setPhase("Lobby");
  await sleep(600);
  mock.setSearch({ queueId: 440, searchState: "Searching", isCurrentlyInQueue: true, timeInQueue: 83, estimatedQueueTime: 120 });
  mock.setPhase("Matchmaking");
  await sleep(1200);
  text = await sidebarText(win);
  check(/In queue/.test(text) && /Ranked flex/.test(text), "queue phase with queue name");
  check(/1:2\d/.test(text) && /est\. 2:00/.test(text), "queue timer and estimate");
  await shot(win, "lcu-03-queue");

  // 4. ready check (auto accept is enabled in the demo settings)
  const accepted = new Promise((resolve) => mock.once("accept", resolve));
  mock.setReadyCheck({ state: "InProgress", playerResponse: "None", timer: 10, declinerIds: [] });
  mock.setPhase("ReadyCheck");
  const acceptedInTime = await Promise.race([accepted.then(() => true), sleep(6000).then(() => false)]);
  check(acceptedInTime, "auto accept answered the ready check through the shared connection");
  await sleep(800);
  text = await sidebarText(win);
  check(/Match accepted|Match found/.test(text), "ready check card");
  await shot(win, "lcu-04-ready-check");

  // 5. champion select — auto pick & ban is switched off here so the card shows the player's own turn
  // (the mock applies picks now; the automation itself is exercised in the autopilot step below)
  await win.webContents.executeJavaScript(`window.api.setChampionSelectSettings({ enabled: false, pickChampionId: 103, banChampionId: 238 })`);
  mock.setSearch(null);
  mock.setReadyCheck(null);
  mock.setChampSelect(JSON.parse(JSON.stringify(fixtures.CHAMP_SELECT)));
  mock.setPhase("ChampSelect");
  await sleep(1500);
  text = await sidebarText(win);
  check(/Champion select/.test(text) && /Picks & bans/.test(text), "champ select phase");
  check(/Your turn to pick/.test(text), "local action highlighted");
  check(/Flex Only#EUW/.test(text) && !/Faker/.test(text), "visible ally shown, hidden allies stay anonymous");
  check(/You/.test(text), "local player marked");
  await shot(win, "lcu-05-champ-select");

  // 6. in game (live client data)
  mock.setChampSelect(null);
  mock.setPhase("InProgress", { gameId: 7000001, isCustom: true });
  await sleep(2500);
  text = await sidebarText(win);
  check(/In game/.test(text), "in-game phase");
  check(/Ahri/.test(text) && /6 \/ 1 \/ 4/.test(text) && /145 cs/.test(text), "live scoreboard for the active player");
  check(/17:\d\d|18:\d\d/.test(text), "game timer");
  await shot(win, "lcu-06-in-game");

  // 7. end of game: capture, rank update, toast, match list
  // The ranked stats the client reports afterwards continue from the demo vault's numbers
  const mainAccount = demo.accounts.find((a) => a.id === "acc-main");
  const lpAfter = Math.min(99, mainAccount.leaguePoints + 22);
  mock.setEndOfGame(fixtures.endOfGame({ gameId: 7000001, custom: true }), {
    ranked: fixtures.rankedStats({ lp: lpAfter, wins: mainAccount.wins + 1, losses: mainAccount.losses, decay: 28 }),
    masteryUpdate: { championId: 103, grade: "S", score: 9, pointsGained: 812, level: 18, hasLeveledUp: false },
  });
  mock.setPhase("EndOfGame", { gameId: 7000001, isCustom: true });
  // The toast shows up as soon as the capture lands (≈2 s for the ranked settle) and auto-dismisses
  let toastSeen = false;
  for (let i = 0; i < 40 && !toastSeen; i++) {
    await sleep(250);
    bodyText = await win.webContents.executeJavaScript(`document.body.innerText`);
    toastSeen = /Victory as Ahri · 10\/2\/8/.test(bodyText);
  }
  check(toastSeen, "game result toast");
  await shot(win, "lcu-07-end-of-game");
  await sleep(1500);
  text = await sidebarText(win);
  check(/Post-game/i.test(text) && /Victory/.test(text), "post-game card with the result");
  check(/10 \/ 2 \/ 8/.test(text) && /Grade S/.test(text), "post-game KDA and mastery grade");
  check(/Saved to Main/.test(text), "game saved to the vault account");
  bodyText = await win.webContents.executeJavaScript(`document.body.innerText`);
  check(new RegExp(`\\b${lpAfter} LP\\b`).test(bodyText), "rank updated from the client immediately after the game");
  const capturedFor = await win.webContents.executeJavaScript(`
    (JSON.parse(localStorage.getItem('sv_match_cache_v1') || '[]')).filter(m => m.matchId === 'EUW1_7000001').map(m => m.puuid).sort()
  `);
  // The client identifies players with its own PUUIDs; each summary must land under the key
  // that account's stats live at (its Riot PUUID), or the game would be invisible in the UI.
  const expectedCapture = ["acc-flex", "acc-main", "acc-smurf"].map((id) => demo.accounts.find((a) => a.id === id)?.puuid).sort();
  check(
    JSON.stringify(capturedFor) === JSON.stringify(expectedCapture),
    `every vault account in the game got its own summary, keyed as the Riot API does (${capturedFor.length} found)`,
  );

  // The captured custom game is in the account's match list, with the client badge
  await win.webContents.executeJavaScript(`document.querySelector('[role="button"][aria-expanded]')?.click();`);
  await sleep(1200);
  await win.webContents.executeJavaScript(`
    (() => {
      const t = [...document.querySelectorAll('[role="tab"]')].find(x => x.textContent.trim() === 'Matches');
      if (t) { t.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })); t.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 })); t.click(); }
    })()
  `);
  await sleep(1200);
  const matchesText = await win.webContents.executeJavaScript(`document.querySelector('[aria-label="Recent matches"]')?.innerText || ''`);
  check(/Custom/.test(matchesText) && /Client/i.test(matchesText) && /Ahri/.test(matchesText), "captured custom game listed with the client badge");
  await shot(win, "lcu-08-match-captured");

  // 8. From client: load history for the account (mock returns the captured game as history)
  mock.state.matches = [
    {
      gameId: 7000000,
      platformId: "EUW1",
      gameCreation: Date.now() - 3 * 3600 * 1000,
      gameDuration: 1500,
      queueId: 0,
      mapId: 11,
      gameMode: "CLASSIC",
      gameType: "CUSTOM_GAME",
      teams: [{ teamId: 100, win: "Fail" }, { teamId: 200, win: "Win" }],
      participants: [
        { participantId: 1, teamId: 100, championId: 75, stats: { win: false, kills: 2, deaths: 7, assists: 3, totalMinionsKilled: 180, goldEarned: 9000, totalDamageDealtToChampions: 12000, totalDamageTaken: 21000, visionScore: 14 }, timeline: { role: "SOLO", lane: "TOP" } },
        { participantId: 2, teamId: 200, championId: 238, stats: { win: true, kills: 9, deaths: 2, assists: 4, totalMinionsKilled: 190, goldEarned: 13000, totalDamageDealtToChampions: 22000, totalDamageTaken: 12000, visionScore: 18 }, timeline: { role: "SOLO", lane: "MIDDLE" } },
      ],
      participantIdentities: [
        { participantId: 1, player: { puuid: "puuid-main", gameName: "Nasus Enjoyer", tagLine: "EUW" } },
        { participantId: 2, player: { puuid: "puuid-flex", gameName: "Flex Only", tagLine: "EUW" } },
      ],
    },
  ];
  await win.webContents.executeJavaScript(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'From client')?.click();`);
  await sleep(2500);
  const afterHistory = await win.webContents.executeJavaScript(`document.querySelector('[aria-label="Recent matches"]')?.innerText || ''`);
  check(/Nasus/.test(afterHistory) && /Defeat/i.test(afterHistory) && /2 \/ 7 \/ 3/.test(afterHistory), "match history loaded from the client");
  check(/Ahri/.test(afterHistory) && /10 \/ 2 \/ 8/.test(afterHistory) && !/8 \/ 6 \/ 2/.test(afterHistory), "the captured game shows this account's own line, not another vault account's");
  await shot(win, "lcu-09-history-from-client");

  // 9. Settings diagnostics
  await win.webContents.executeJavaScript(`document.querySelector('[data-onboarding="settings"]')?.click();`);
  await sleep(1200);
  const settingsText = await win.webContents.executeJavaScript(`document.getElementById('lcu')?.innerText || ''`);
  check(/Connected/.test(settingsText) && /Nasus Enjoyer#EUW/.test(settingsText) && /WebSocket live/.test(settingsText) && /lockfile/.test(settingsText), "settings diagnostics");
  await shot(win, "lcu-10-settings");

  // 10. unknown account signed in → "Add to vault" pre-fills the dialog
  mock.setPhase("None");
  mock.setSummoner(fixtures.OTHERS["puuid-stranger"]);
  await sleep(1200);
  await win.webContents.executeJavaScript(`document.querySelector('[data-onboarding="nav-accounts"]')?.click();`);
  await sleep(800);
  text = await sidebarText(win);
  check(/Stranger#EUW/.test(text) && /Not in your vault/.test(text), "unknown signed-in account detected");
  await win.webContents.executeJavaScript(`[...document.querySelectorAll('aside button')].find(b => /Add .* to the vault/.test(b.textContent))?.click();`);
  await sleep(1000);
  const dialogValue = await win.webContents.executeJavaScript(`document.getElementById('summonerName')?.value || ''`);
  check(dialogValue === "Stranger#EUW", "add dialog pre-filled from the client");
  await shot(win, "lcu-11-add-from-client");

  // 11b. the automatic announcement waits for the first player instead of firing into an empty lobby
  await win.webContents.executeJavaScript(`document.querySelector('[data-onboarding="nav-customs"]')?.click();`);
  await sleep(1200);
  const generated = await win.webContents.executeJavaScript(`
    (() => {
      const button = [...document.querySelectorAll("button")].find((b) => /Generate teams/i.test(b.textContent || ""));
      if (!button || button.disabled) return false;
      button.click();
      return true;
    })()
  `);
  await sleep(800);
  check(generated, "customs roster ready and balanced");

  mock.setLobby(null);
  mock.setLobbyChat(false);
  await sleep(400);
  await win.webContents.executeJavaScript(`
    (() => {
      const button = [...document.querySelectorAll("button")].find((b) => /Create lobby/i.test(b.textContent || ""));
      if (button && !button.disabled) button.click();
    })()
  `);
  await sleep(2500);
  bodyText = await win.webContents.executeJavaScript(`document.body.innerText`);
  check(mock.postedMessages().length === 0, "nothing is posted while the lobby is empty");
  check(/only opens when the first player joins/i.test(bodyText), "the waiting announcement is shown");
  await shot(win, "lcu-13-announce-waiting");

  // the first other player arrives: the client opens the room, and the sheet goes out
  mock.setLobby(fixtures.CUSTOM_LOBBY);
  mock.setLobbyChat(true);
  for (let i = 0; i < 40 && mock.postedMessages().length === 0; i++) await sleep(250);
  const posted = mock.postedMessages()[0] || "";
  check(mock.postedMessages().length === 1, `the team sheet is posted once someone joins (${mock.postedMessages().length} message)`);
  check(/BLUE/.test(posted) && /RED/.test(posted), "the posted message is the team sheet");
  await shot(win, "lcu-14-announce-posted");

  // 11c. queue autopilot: the app opens the ranked lobby, sends the roles, queues, picks per
  // role with a fallback, plays again after the game and stops after the requested games.
  mock.setLobby(null);
  mock.setLobbyChat(false);
  mock.setPhase("None");
  mock.setSummoner(fixtures.SUMMONER);
  await win.webContents.executeJavaScript(`document.querySelector('[data-onboarding="nav-accounts"]')?.click();`);
  for (let i = 0; i < 40 && !/Nasus Enjoyer#EUW/.test(text); i++) {
    await sleep(250);
    text = await sidebarText(win);
  }
  await win.webContents.executeJavaScript(`
    Promise.all([
      window.api.setAutopilotSettings({ queueId: 420, primary: "MIDDLE", secondary: "TOP", keepPlaying: true, games: 2, requeueDelayMs: 3000 }),
      window.api.setChampionSelectSettings({ enabled: true, picks: { MIDDLE: [157, 103, 134] }, bans: [64, 350] }),
    ])
  `);
  mock.setPickable([103, 134, 238]);
  await sleep(600);
  const writesBefore = mock.writes().length;
  const queueNow = await win.webContents.executeJavaScript(`
    (() => {
      const b = document.querySelector('[data-testid="autopilot-queue-now"]');
      if (b) b.click();
      return b ? b.textContent : "";
    })()
  `);
  check(/Queue now/.test(queueNow || ""), `the sidebar offers Queue now for the signed-in account (${JSON.stringify(queueNow)})`);
  const queueWrites = () => mock.writes().slice(writesBefore);
  for (let i = 0; i < 40 && !queueWrites().some((w) => w.method === "POST" && w.path === "/lol-lobby/v2/lobby/matchmaking/search"); i++) await sleep(250);
  const lobbyWrite = queueWrites().find((w) => w.method === "POST" && w.path === "/lol-lobby/v2/lobby");
  const rolesWrite = queueWrites().find((w) => w.method === "PUT" && w.path === "/lol-lobby/v2/lobby/members/localMember/position-preferences");
  check(!!lobbyWrite && lobbyWrite.body.queueId === 420, "autopilot opened the Ranked Solo/Duo lobby");
  check(!!rolesWrite && rolesWrite.body.firstPreference === "MIDDLE" && rolesWrite.body.secondPreference === "TOP", "autopilot sent the role preferences");
  check(queueWrites().some((w) => w.method === "POST" && w.path === "/lol-lobby/v2/lobby/matchmaking/search"), "autopilot started the search");
  await sleep(1200);
  text = await sidebarText(win);
  check(/Autopilot/.test(text) && /game 1 of 2/i.test(text), "the activity card shows the session progress");
  check(/Stop autopilot/i.test(text), "the client card offers to stop the autopilot");
  await shot(win, "lcu-15-autopilot-queue");

  // ready check, then champion select: mid list is [157, 103, 134], 157 is banned → 103
  const accepted2 = new Promise((resolve) => mock.once("accept", resolve));
  mock.setReadyCheck({ state: "InProgress", playerResponse: "None", timer: 10, declinerIds: [] });
  mock.setPhase("ReadyCheck", { queue: fixtures.QUEUE_INFO[420] });
  await Promise.race([accepted2, sleep(6000)]);
  mock.setSearch(null);
  mock.setReadyCheck(null);
  const champSelect = JSON.parse(JSON.stringify(fixtures.CHAMP_SELECT));
  champSelect.queueId = 420;
  champSelect.timer.internalNowInEpochMs = Date.now();
  champSelect.myTeam[2].championId = 0;
  champSelect.actions = [[{ id: 12, actorCellId: 2, championId: 0, type: "pick", completed: false, isInProgress: true, isAllyAction: true }]];
  mock.setChampSelect(champSelect);
  mock.setPhase("ChampSelect", { queue: fixtures.QUEUE_INFO[420] });
  for (let i = 0; i < 40 && !mock.writes().some((w) => /\/actions\/12$/.test(w.path) && w.body && w.body.completed); i++) await sleep(250);
  const locked = mock.writes().find((w) => /\/actions\/12$/.test(w.path) && w.body && w.body.completed);
  const declared = mock.writes().find((w) => w.path === "/lol-champ-select/v1/session/my-selection");
  check(!!locked && locked.body.championId === 103, `auto pick fell back to the second champion of the mid list, the first being banned (${locked ? locked.body.championId : "none"})`);
  check(!!declared && declared.body.championId === 103, "the intended champion was declared to the team first");
  await sleep(800);
  await shot(win, "lcu-16-autopilot-champ-select");

  // game 1 ends → countdown → play again → queue again
  mock.setChampSelect(null);
  mock.setPhase("InProgress", { gameId: 7000101, queue: fixtures.QUEUE_INFO[420] });
  await sleep(1500);
  text = await sidebarText(win);
  check(/game 1 of 2/i.test(text), "the first game counts as game 1 of 2");
  const searchesBeforeEnd = mock.writes().filter((w) => w.method === "POST" && w.path === "/lol-lobby/v2/lobby/matchmaking/search").length;
  mock.setEndOfGame(fixtures.endOfGame({ gameId: 7000101, custom: false }), { masteryUpdate: null });
  mock.setPhase("EndOfGame", { gameId: 7000101, queue: fixtures.QUEUE_INFO[420] });
  await sleep(1500);
  text = await sidebarText(win);
  check(/playing again in \d+ s/i.test(text), "the post-game countdown is shown");
  await shot(win, "lcu-17-autopilot-post-game");
  for (let i = 0; i < 60 && mock.writes().filter((w) => w.method === "POST" && w.path === "/lol-lobby/v2/lobby/matchmaking/search").length <= searchesBeforeEnd; i++) await sleep(250);
  check(mock.writes().some((w) => w.method === "POST" && w.path === "/lol-lobby/v2/play-again"), "autopilot asked to play again after the delay");
  check(mock.writes().filter((w) => w.method === "POST" && w.path === "/lol-lobby/v2/lobby/matchmaking/search").length === searchesBeforeEnd + 1, "autopilot queued again for game 2");

  // game 2 ends → the session is complete, nothing else is queued
  mock.setSearch(null);
  mock.setPhase("InProgress", { gameId: 7000102, queue: fixtures.QUEUE_INFO[420] });
  await sleep(800);
  mock.setEndOfGame(fixtures.endOfGame({ gameId: 7000102, custom: false }), { masteryUpdate: null });
  mock.setPhase("EndOfGame", { gameId: 7000102, queue: fixtures.QUEUE_INFO[420] });
  let finished = false;
  for (let i = 0; i < 24 && !finished; i++) {
    await sleep(250);
    bodyText = await win.webContents.executeJavaScript(`document.body.innerText`);
    finished = /Autopilot finished/i.test(bodyText);
  }
  check(finished, "the session ends with a toast after the requested games");
  await sleep(4000);
  check(mock.writes().filter((w) => w.method === "POST" && w.path === "/lol-lobby/v2/play-again").length === 1, "no play again after the last game");
  text = await sidebarText(win);
  check(/Queue now/.test(text) && !/Stop autopilot/i.test(text), "the client card offers Queue now again once the session is over");
  await shot(win, "lcu-18-autopilot-done");
  mock.setPhase("None");
  mock.setLobby(null);

  // 11. client closed → everything degrades gracefully
  await mock.close();
  let closedText = "";
  for (let i = 0; i < 60 && !/Client closed/.test(closedText); i++) {
    await sleep(500);
    closedText = await sidebarText(win);
  }
  check(/Client closed/.test(closedText), "sidebar falls back to 'Client closed' when the client exits");
  await shot(win, "lcu-12-client-closed");
}

app.whenReady().then(async () => {
  let mock = null;
  try {
    mock = await startMockLcu();
    process.env.SV_LCU_LOCKFILE = mock.lockfile;
    process.env.SV_LIVE_CLIENT_PORT = String(mock.livePort);
    console.log(`mock LCU on port ${mock.port}, live data on ${mock.livePort}`);
    // Boot the real main process only now, so it discovers the mock lockfile
    require("../electron/main.cjs");
    await run(mock);
  } catch (error) {
    console.error("LCU screenshot run failed:", error);
    failures.push(String(error && error.message));
  } finally {
    try {
      if (mock) await mock.close();
    } catch {
      /* already closed */
    }
    server.close();
    console.log(failures.length === 0 ? "ALL CHECKS PASSED" : `FAILED CHECKS: ${failures.length}\n - ${failures.join("\n - ")}`);
    process.exitCode = failures.length === 0 ? 0 : 1;
    app.isQuitting = true;
    app.quit();
  }
});
