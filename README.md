# Summoner Vault 🗝️

A desktop vault for your League of Legends accounts: ranks and LP history, decay watch, one-click login, champion-select automation and per-account statistics — all stored locally, credentials encrypted.

![License](https://img.shields.io/badge/license-MIT-blue.svg)
![Platform](https://img.shields.io/badge/platform-Windows-lightgrey.svg)

## ✨ Features

### The vault
- **Every account at a glance** — Riot ID, label, tags, level, Solo/Duo and Flex rank with LP, winrate, hot-streak flag and decay countdown per queue.
- **Overview strip** — top account, LP gained this week, average winrate and decay watch.
- **Search, filter, sort** — by name/label/tag/note, tier, region, tag; sort by rank, LP this week, winrate, decay urgency, recent activity or your own drag-and-drop order.
- **Live client status** — see which account is signed in to the League client (the row lights up), change your online status, reload a stuck client or sign out.
- **Keyboard shortcuts** — `Ctrl K` search, `Ctrl N` add account, `Ctrl R` sync all.

### Per-account statistics
- **Rank history** — every sync records a snapshot; an LP-over-time chart with peak and net change, plus a 7-day delta and sparkline on each row.
- **Recent form** — last 10 results, current streak, longest win streak, role breakdown.
- **Champions** — games, winrate, KDA, CS/min and damage per champion; top mastery.
- **Matches** — role, queue, KDA, kill participation, CS/min, damage share, vision, gold, multi-kills, first blood and a performance score with an **MVP** badge.
- **Highlights & duos** — best KDA, most kills, most damage, best farming, longest game, biggest multi-kill; teammates you queue with most.
- **Insights page** — your accounts as a ladder, tier distribution, decay watchlist and records across the whole vault.

### Automation (League client)
- 🚀 **One-click login** with a step-by-step progress indicator.
- ✅ **Auto accept** ready checks, even while minimised to the tray.
- ⚔️ **Auto pick & ban** in champion select — remembered between launches.
- ⏱️ **Decay tracking** from the client, estimated day by day, with optional system notifications 3 days before an account decays.

### Data & safety
- 💾 Everything stays on this computer; credentials are AES-256-GCM encrypted with a machine-bound key.
- 📦 **Encrypted backups** — export/import the vault with a passphrase.
- ⚡ Immutable match cache and request budgeting so the Riot API rate limits are respected; stale data is shown instantly while it refreshes.
- 🔑 Use your own Riot API key (recommended) — clear, actionable errors when a key expires.

## 📥 Installation

### Download
1. Grab the latest installer from the Releases page.
2. Run it — the app minimises to the system tray instead of closing.

### Build from source
```bash
npm install
npm run dev:desktop     # Vite + Electron with hot reload
npm run build:desktop   # Windows installer in release/
```

## ⚙️ First launch
1. **Riot API key** (recommended) — get one at [developer.riotgames.com](https://developer.riotgames.com/). Development keys expire every 24 hours; a registered personal product gives a permanent key. Without a key the app uses a shared, rate-limited default.
2. **Riot client path** — in Settings › Riot client, point to `RiotClientServices.exe` (usually `C:\Riot Games\Riot Client\RiotClientServices.exe`). Required for one-click login.
3. A short guided tour walks you through the interface. Restart it any time from Settings › Data & cache.

## 🎮 Usage
- **Add account** → Riot ID (`Name#TAG`), region, client credentials, optional label, tags and notes. Rank, level and icon are fetched automatically.
- Click a row to open its statistics; the `⋯` menu syncs, copies the Riot ID / login / password, edits or removes the account.
- **Connect** restarts the Riot client and types the credentials — keep your hands off the keyboard and mouse until the client is signed in.
- Accounts refresh on their own every 10 minutes; **Sync all** forces it and records a new rank snapshot.

## 🛠️ Technologies
React 18 · TypeScript · Vite · Tailwind CSS · shadcn/ui · Recharts · Electron · Riot Games API · League Client (LCU) API · Data Dragon / Community Dragon.

```bash
npm run typecheck   # tsc
npm run lint        # eslint
npm test            # vitest (pure logic: stats, rank history, backup, API errors…)
npm run build && npx electron scripts/screenshot.cjs   # visual smoke test (throwaway userData + demo accounts)
```

## ⚠️ Disclaimer
Summoner Vault is not endorsed by Riot Games and does not reflect the views or opinions of Riot Games or anyone officially involved in producing or managing League of Legends. The automated login uses input simulation, which may conflict with Riot's terms of service — use it at your own risk. Provided "as is", without warranty.

## 📄 License
MIT
