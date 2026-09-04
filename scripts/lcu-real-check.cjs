/**
 * Read-only check of the app against the REAL League client: boots the built renderer with a
 * throwaway vault (demo accounts, every automation OFF), waits for the client connection and
 * captures the sidebar and the Settings › Client connection diagnostics.
 * Nothing is written to the client: the watchers only read status, gameflow and stats.
 *
 * Usage: npm run build && npx electron scripts/lcu-real-check.cjs [outDir]
 */
const { app, BrowserWindow } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const http = require("http");
const handler = require("serve-handler");
const demo = require("./demo-data.cjs");

const outDir = process.argv[2] || path.join(process.cwd(), "screenshots", "real");
fs.mkdirSync(outDir, { recursive: true });

const userData = path.join(os.tmpdir(), `summoner-vault-real-check-${Date.now()}`);
fs.mkdirSync(userData, { recursive: true });
app.setPath("userData", userData);
fs.writeFileSync(path.join(userData, "accounts.json"), JSON.stringify(demo.accounts, null, 2));
fs.writeFileSync(
  path.join(userData, "settings.json"),
  JSON.stringify({ ...demo.settings, autoAcceptEnabled: false, championSelect: { enabled: false, pickChampionId: null, banChampionId: null }, lcu: { captureGames: true, liveGame: true, notifyGameEnd: false } }, null, 2),
);

const distPath = path.join(__dirname, "..", "dist");
if (!fs.existsSync(path.join(distPath, "index.html"))) {
  console.error("dist/ not found. Run `npm run build` first.");
  process.exit(1);
}
const PORT = 17397;
const server = http.createServer((req, res) => handler(req, res, { public: distPath, rewrites: [{ source: "**", destination: "/index.html" }] }));
server.listen(PORT, "127.0.0.1");
process.env.SV_RENDERER_URL = `http://127.0.0.1:${PORT}/`;
require("../electron/main.cjs");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function shot(win, name) {
  let image = await win.webContents.capturePage();
  for (let attempt = 0; attempt < 5 && image.isEmpty(); attempt++) {
    await sleep(400);
    image = await win.webContents.capturePage();
  }
  fs.writeFileSync(path.join(outDir, `${name}.png`), image.toPNG());
  console.log("saved", name);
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
    location.reload();
  `);
  await new Promise((resolve) => win.webContents.once("did-finish-load", resolve));

  let text = "";
  for (let i = 0; i < 60 && !/#/.test(text.split("LEAGUE CLIENT")[1] || ""); i++) {
    await sleep(500);
    text = await win.webContents.executeJavaScript(`document.querySelector('aside')?.innerText || ''`);
  }
  const clientBlock = (text.split("LEAGUE CLIENT")[1] || "").split("AUTOMATION")[0].trim().replace(/\s+/g, " ");
  console.log("sidebar client block:", clientBlock || "(empty)");
  await shot(win, "real-01-sidebar");

  await win.webContents.executeJavaScript(`document.querySelector('[data-onboarding="settings"]')?.click();`);
  await sleep(1500);
  const diag = await win.webContents.executeJavaScript(`document.getElementById('lcu')?.innerText || ''`);
  console.log("settings diagnostics:", diag.replace(/\s+/g, " ").slice(0, 600));
  await win.webContents.executeJavaScript(`document.getElementById('lcu')?.scrollIntoView({ block: 'start' });`);
  await sleep(600);
  await shot(win, "real-02-settings");
}

app.whenReady().then(async () => {
  try {
    await run();
  } catch (error) {
    console.error("Real client check failed:", error);
    process.exitCode = 1;
  } finally {
    server.close();
    app.isQuitting = true;
    app.quit();
  }
});
