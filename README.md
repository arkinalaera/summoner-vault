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
- **Rank history** — every sync records a snapshot; an LP-over-time chart with peak and net change, plus a 7-day delta and sparkline on each row. Above the chart: what a win and a loss are worth on this account and how far the next rank is at your winrate; on and below it: the promotions, demotions and decay read from the history.
- **LP per game** — each ranked match shows the LP it moved, read from the rank recorded around it. Games synced together share their group total rather than an invented split; a game that crossed a division is flagged **Promoted** / **Demoted**.
- **Recent form** — last 10 results, current streak, longest win streak, role breakdown.
- **Champions** — games, winrate, KDA, CS/min and damage per champion; top mastery.
- **Matches** — role, queue, KDA, kill participation, CS/min, damage share, vision, gold, multi-kills, first blood and a performance score with an **MVP** badge.
- **Highlights & duos** — best KDA, most kills, most damage, best farming, longest game, biggest multi-kill; teammates you queue with most.
- **Insights page** — your accounts as a ladder with today's LP and results, tier distribution, decay watchlist, the vault's milestones of the last 30 days and records across the whole vault.
- **Promotion alerts** — a toast (and a system notification, when game result notifications are on) whenever a sync finds an account promoted or demoted.

### League client integration
- 🔌 **Automatic detection** of the running client (lockfile, then process scan) with live events over its WebSocket — no configuration, works with or without League open.
- 👤 **Who is signed in** — the sidebar shows the Riot ID, region and vault entry of the signed-in account, confirms one-click logins, and offers to add an unknown account to the vault in one click.
- 🕹️ **Live activity card** — lobby members (custom teams, bots, vault badges), queue timer, ready check, champion select picks/bans (respecting Riot's hidden names), in-game scoreboard (official Live Client Data API) and the post-game result.
- 🏁 **Game capture** — every finished game of a vault account is saved the second it ends, **custom games included** (invisible to the Riot API); rank, LP and decay refresh immediately, with a toast/notification showing the result, KDA, LP change and mastery grade. Several vault accounts in the same game each get their own entry.
- 🛟 **Riot API fallback** — when your API key expires or is rate limited, ranks, levels, icons, match history and mastery can be read from the client for accounts on its region (“From client” in the Matches tab). The client needs no key at all.
- 🔄 **Client controls** — restart a stuck client interface or bring the client window to front through the client's own API.

### Custom games (5v5)
- ⚖️ **Team balancer** — rate your ten players from 1 to 10, tick the roles each of them wants, and the app splits them into two sides. The search is exhaustive rather than a heuristic: every possible split is scored against every role assignment, so the answer is provably the closest one.
- 🎯 **Balance first, roles second** — the smallest rating gap wins; among the splits that tie, the one with the fewest autofills, spread evenly across both teams. "Other proposal" walks the ranked list when you would rather trade a point of gap for a complete composition.
- 📌 **Pin and swap** — pin a player to a side before regenerating, or trade two players by hand; roles are reassigned optimally and the new gap is shown immediately.
- 🔎 **Rank lookup by Riot ID** — reads the League client first (free, no API key, own region only) and falls back to the Riot API. The rank only *suggests* a rating; once you set one yourself it is never overwritten.
- 🎮 **Lobby in one click** — creates the custom game, invites everyone the client can address, posts the team sheet in the lobby chat and can start champion select. Riot exposes no way to move another player between teams, so everyone picks their own side.

### Automation (League client)
- 🚀 **One-click login** with a step-by-step progress indicator; once the Riot Client is signed in, League of Legends is started for you through the Riot Client's own “Play” API when the launcher does not open it by itself.
- ✅ **Auto accept** ready checks the instant they appear, even while minimised to the tray.
- ⚔️ **Auto pick & ban** in champion select — ordered lists per role (Top, Jungle, Mid, Bot, Support) plus a default list for blind pick, ARAM and customs. The first champion the client lets you pick is chosen, so a banned, taken or unowned champion falls through to the next one; bans never target a champion an ally declared. Remembered between launches.
- 🎯 **Queue autopilot** — after a one-click login (or on *Queue now* in the sidebar) the app opens the lobby of your queue, sets your primary and secondary roles and starts the search. With *Keep playing* it returns to the lobby after each game and queues again until the requested number of games, then stops. Stopping it leaves the queue but never a champion select or a game.
- 👤 **Status after login** — per account, the chat status (online, away, appear offline, mobile) applied once its one-click login is confirmed.
- 🖱️ **Connect from the tray** — the tray menu lists your accounts; picking one opens the window and starts its login.
- ⏱️ **Decay tracking** from the client, estimated day by day, with optional system notifications 3 days before an account decays.

### Data & safety
- 💾 Everything stays on this computer; credentials are AES-256-GCM encrypted with a machine-bound key.
- 📦 **Encrypted backups** — export/import the vault with a passphrase.
- ⚡ Immutable match cache and request budgeting so the Riot API rate limits are respected; stale data is shown instantly while it refreshes.
- 🔑 Your own Riot API key, checked with Riot before it is saved — clear, actionable errors when it expires. No key is bundled with the app.
- 🔔 **Update check** — the latest GitHub release is looked up at most every 6 hours (and on demand in Settings › About); when a newer version exists, the sidebar offers its download page. Nothing is downloaded on its own.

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
1. **Riot API key** (required) — get one at [developer.riotgames.com](https://developer.riotgames.com/) and paste it on first launch or in Settings › Riot API key; it is checked with Riot before being saved and stored only on your machine. Development keys expire every 24 hours; a registered personal product gives a permanent key. **Summoner Vault ships no key** — a shared one would be rate limited across every player and expire daily. Without one, ranks, match history and player search are unavailable; one-click login and the League client features still work.
2. **Riot client path** — in Settings › Riot client, point to `RiotClientServices.exe` (usually `C:\Riot Games\Riot Client\RiotClientServices.exe`). Required for one-click login.
3. A short guided tour walks you through the interface. Restart it any time from Settings › Data & cache.

## 🎮 Usage
- **Add account** → Riot ID (`Name#TAG`), region, client credentials, optional label, tags and notes. Rank, level and icon are fetched automatically.
- Click a row to open its statistics; the `⋯` menu syncs, copies the Riot ID / login / password, edits or removes the account.
- **Connect** restarts the Riot client and types the credentials — keep your hands off the keyboard and mouse until the client is signed in.
- Accounts refresh on their own every 10 minutes; **Sync all** forces it and records a new rank snapshot.
- **Customs** → add ten players, give each a rating and their roles, **Generate teams**, then **Create lobby & invite**. A Riot ID is optional but needed to fetch a rank and to send an invitation.
- **Automation** → the sidebar holds the switches (auto accept, auto pick & ban with quick pick/ban, queue after login with the queue, roles and number of games); Settings › Automation holds the per-role champion lists, the ban list and the post-game delay before playing again.

## 🛠️ Technologies
React 18 · TypeScript · Vite · Tailwind CSS · shadcn/ui · Recharts · Electron · Riot Games API · League Client (LCU) API · Data Dragon / Community Dragon.

```bash
npm run typecheck   # tsc
npm run lint        # eslint
npm test            # vitest (pure logic + the League client layer against a mock client)
npm run build && npm run smoke       # visual smoke test (throwaway userData + demo accounts)
npm run build && npm run smoke:lcu   # end-to-end League client scenario: lobby → queue → champ select → game → results
npm run lcu:mock                     # standalone fake League client (prints a lockfile path for SV_LCU_LOCKFILE)
```

### League client (LCU) notes
The client integration lives in `electron/lcu/` (credential discovery, HTTPS transport pinned to Riot's root certificate with an unverified fallback, WAMP WebSocket, connection state machine, watchers) and `src/lib/lcu.ts` (pure conversions). The League Client API is **not officially supported** by Riot Games: endpoints and fields can change with any patch, so every field is treated as optional and the app keeps working when the client is closed or the API misbehaves. Riot does not allow client apps for players in Korea — the integration switches itself off there. If you distribute a build, declare the League Client API usage on your application in the [Riot Developer Portal](https://developer.riotgames.com/).

## ⚠️ Disclaimer
Summoner Vault is not endorsed by Riot Games and does not reflect the views or opinions of Riot Games or anyone officially involved in producing or managing League of Legends. The automated login uses input simulation and the auto accept / auto pick features automate client actions, which may conflict with Riot's terms of service — use them at your own risk. Provided "as is", without warranty.

## 📄 License
MIT
