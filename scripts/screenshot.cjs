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
const { accounts, matches, statsCache, settings, customs } = require("./demo-data.cjs");

fs.writeFileSync(path.join(userData, "accounts.json"), JSON.stringify(accounts, null, 2));
fs.writeFileSync(path.join(userData, "settings.json"), JSON.stringify(settings, null, 2));
fs.writeFileSync(path.join(userData, "customs.json"), JSON.stringify(customs, null, 2));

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
// The demo settings enable auto accept / auto pick: never let this run touch a real League client.
process.env.SV_LCU_DISABLED = "1";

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
    if (tab === "Rank history") {
      // The milestones list sits under the chart
      await scrollToBottom(win);
      await shot(win, "05b-account-history-bottom");
      await win.webContents.executeJavaScript(`document.querySelector('main')?.scrollTo(0, 0);`);
      await sleep(400);
    }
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

  // Customs
  await win.webContents.executeJavaScript(`document.querySelector('[data-onboarding="nav-customs"]')?.click();`);
  await sleep(2500);
  // capturePage can hand back the previous page's frame right after a route change
  await win.webContents.executeJavaScript(`document.querySelector('main')?.scrollTo(0, 0);`);
  await sleep(1200);
  await shot(win, "15-customs");
  const generated = await win.webContents.executeJavaScript(`
    (() => {
      const button = [...document.querySelectorAll('button')].find(b => b.textContent.trim().startsWith('Generate teams') && !b.disabled);
      if (button) button.click();
      return { found: !!button };
    })()
  `);
  console.log("customs generate", generated);
  await sleep(1200);
  await shot(win, "16-customs-teams");
  // Taller, so the lobby panel and its disabled-state reasons fit in one frame
  win.setSize(1600, 1200);
  await sleep(600);
  await scrollToBottom(win);
  await shot(win, "17-customs-lobby");
  win.setSize(1600, 940);
  await sleep(400);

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
