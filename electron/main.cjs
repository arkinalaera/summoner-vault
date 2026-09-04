// electron/main.cjs
const { app, BrowserWindow, ipcMain, dialog, Menu, Tray, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const http = require("http");
const handler = require("serve-handler");
const { LoginManager } = require("./services/login-manager.cjs");
const { ReadyCheckService } = require("./services/ready-check.cjs");
const { ChampionSelectService } = require("./services/champion-select.cjs");
const { ClientActions } = require("./services/client-actions.cjs");
const { RiotClientApi } = require("./services/riot-client.cjs");
const { encryptAccount, decryptAccount } = require("./utils/encryption.cjs");
const { refreshLeagueClient } = require("./services/client-refresh.cjs");
const { createLcu, DEFAULT_LCU_SETTINGS } = require("./lcu/index.cjs");
const { trayMenuTemplate } = require("./services/tray-menu.cjs");
const { AutopilotService, DEFAULT_AUTOPILOT_SETTINGS } = require("./services/autopilot.cjs");
const queueApi = require("./lcu/queue.cjs");

let mainWindow;
let tray;
let server;
let settingsFilePath = "";
let accountsFilePath = "";
let customsFilePath = "";
let settings = {
  leaguePath: "",
  autoAcceptEnabled: false,
  riotApiKey: "",
  backgroundTheme: "dark", // dark, darker, blue, purple, green, custom
  customBackgroundColor: "#0d0f1a",
  championSelect: {
    enabled: false,
    pickChampionId: null,
    banChampionId: null,
  },
  // League client integration (see electron/lcu)
  lcu: { ...DEFAULT_LCU_SETTINGS },
  // Queue autopilot (see electron/services/autopilot.cjs)
  autopilot: { ...DEFAULT_AUTOPILOT_SETTINGS },
};
let ipcRegistered = false;
let loginManager;
let readyCheckService;
let championSelectService;
let clientActions;
let lcu;
let riotClient;
let autopilot;

const isDev = !app.isPackaged; // true en dev, false dans le .exe

// Empêcher le lancement de multiples instances
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  // Si une instance existe déjà, quitter cette nouvelle instance
  app.quit();
} else {
  // Si quelqu'un essaie de lancer une deuxième instance, focus la fenêtre existante
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

// Root directory is one level up from electron/
const rootDir = path.join(__dirname, "..");

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: "#0b0f1a",
    title: "Summoner Vault",
    icon: path.join(rootDir, "resources", "favicon.ico"),
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, "preload.cjs"),
    },
  });

  // Remove menu bar completely
  Menu.setApplicationMenu(null);

  // Links the renderer opens (release page, Riot developer portal) belong in the system
  // browser, never in a bare Electron window.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch((error) => console.error("Failed to open link:", error));
    }
    return { action: "deny" };
  });

  if (isDev) {
    // DEV: Vite on port 8080 (override with SV_RENDERER_URL, e.g. for screenshot/e2e scripts)
    mainWindow.loadURL(process.env.SV_RENDERER_URL || "http://localhost:8080");
  } else {
    // PROD: Fixed HTTP server on 127.0.0.1:17321
    const distPath = path.join(rootDir, "dist");
    const PROD_PORT = 17321;

    server = http.createServer((request, response) => {
      return handler(request, response, {
        public: distPath,
        // Single-page app: deep links such as /insights must resolve to index.html
        rewrites: [{ source: "**", destination: "/index.html" }],
      });
    });

    server.listen(PROD_PORT, "127.0.0.1", () => {
      const url = `http://127.0.0.1:${PROD_PORT}/`;
      console.log("Serving dist from", distPath, "at", url);
      mainWindow.loadURL(url);
      // mainWindow.webContents.openDevTools(); // si tu veux debug
    });
  }

  // Intercepter le minimize pour cacher dans le tray
  mainWindow.on("minimize", (event) => {
    event.preventDefault();
    mainWindow.hide();
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.show();
  mainWindow.focus();
}

/** Coalesces the tray rebuilds a burst of account writes would otherwise trigger. */
let trayRefreshTimer = null;

function scheduleTrayRefresh() {
  if (trayRefreshTimer) return;
  trayRefreshTimer = setTimeout(() => {
    trayRefreshTimer = null;
    void refreshTray();
  }, 300);
  trayRefreshTimer.unref?.();
}

/**
 * Rebuilds the tray menu: Open, Connect ▸ one entry per vault account (names only — the
 * credentials stay encrypted on disk and the renderer runs the login), Quit.
 */
async function refreshTray() {
  if (!tray || tray.isDestroyed()) return;
  let accounts = [];
  try {
    accounts = await loadAccounts();
  } catch (error) {
    console.error("Failed to read accounts for the tray menu:", error);
  }
  const template = trayMenuTemplate({
    accounts: accounts.map((a) => ({ id: a.id, summonerName: a.summonerName, accountName: a.accountName, region: a.region })),
    canLogin: !!settings.leaguePath,
    onOpen: showMainWindow,
    onConnect: (accountId) => {
      showMainWindow();
      sendToRenderer("app:tray-login", { accountId });
    },
    onQuit: () => {
      app.isQuitting = true;
      app.quit();
    },
  });
  tray.setContextMenu(Menu.buildFromTemplate(template));
}

function createTray() {
  const iconPath = path.join(rootDir, "resources", "favicon.ico");
  tray = new Tray(iconPath);
  tray.setToolTip("Summoner Vault");
  void refreshTray();

  // Double-clic sur l'icône pour afficher la fenêtre
  tray.on("double-click", showMainWindow);
}

async function loadSettings() {
  if (!settingsFilePath) return;
  try {
    const raw = await fs.promises.readFile(settingsFilePath, "utf-8");
    const parsed = JSON.parse(raw);
    settings = {
      ...settings,
      ...parsed,
      lcu: { ...DEFAULT_LCU_SETTINGS, ...(parsed && typeof parsed.lcu === "object" ? parsed.lcu : {}) },
    };
  } catch (error) {
    if (error && error.code !== "ENOENT") {
      console.error("Failed to read settings:", error);
    }
  }
}

async function saveSettings() {
  if (!settingsFilePath) return;
  try {
    await fs.promises.mkdir(path.dirname(settingsFilePath), { recursive: true });
    await fs.promises.writeFile(
      settingsFilePath,
      JSON.stringify(settings, null, 2),
      "utf-8"
    );
  } catch (error) {
    console.error("Failed to persist settings:", error);
  }
}

// Accounts file-based storage.
//
// This process is the only writer, so the parsed list is kept in memory. A "sync all" over
// twenty accounts writes the file once per account, and each write used to be preceded by a
// full read + JSON.parse — plus a second one for the tray menu. With rank histories of up to
// 500 snapshots per account that is megabytes of parsing per sync, all of it avoidable.
// Callers still get their own array so the existing mutate-then-save flows are unaffected.
let accountsCache = null;

async function loadAccounts() {
  if (!accountsFilePath) return [];
  if (accountsCache) return accountsCache.slice();
  try {
    const raw = await fs.promises.readFile(accountsFilePath, "utf-8");
    const parsed = JSON.parse(raw);
    accountsCache = Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    if (error && error.code !== "ENOENT") {
      console.error("Failed to read accounts:", error);
      return [];
    }
    accountsCache = [];
  }
  return accountsCache.slice();
}

async function saveAccounts(accounts) {
  if (!accountsFilePath) return;
  try {
    await fs.promises.mkdir(path.dirname(accountsFilePath), { recursive: true });
    await fs.promises.writeFile(
      accountsFilePath,
      JSON.stringify(accounts, null, 2),
      "utf-8"
    );
    accountsCache = accounts.slice();
    // The tray's Connect submenu mirrors the vault
    scheduleTrayRefresh();
  } catch (error) {
    console.error("Failed to persist accounts:", error);
  }
}

// Custom game roster storage. Unlike accounts it holds no credentials, so it is
// stored in the clear — nothing here is worth encrypting.
const DEFAULT_CUSTOMS = {
  players: [],
  lobby: { name: "", password: "", queueId: 3130, spectatorPolicy: "AllAllowed", announceInChat: true },
  updatedAt: "",
};

// Early builds stored the game mode as `mutatorId`, which was a misreading: the value is
// a queue id. Carry the stored choice over so nobody silently loses their pick mode.
function migrateLobby(stored) {
  const lobby = { ...DEFAULT_CUSTOMS.lobby, ...(stored && typeof stored === "object" ? stored : {}) };
  if (lobby.queueId === undefined && Number.isFinite(Number(lobby.mutatorId))) {
    lobby.queueId = Number(lobby.mutatorId);
  }
  delete lobby.mutatorId;
  return lobby;
}

async function loadCustoms() {
  if (!customsFilePath) return { ...DEFAULT_CUSTOMS };
  try {
    const raw = await fs.promises.readFile(customsFilePath, "utf-8");
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_CUSTOMS,
      ...parsed,
      players: Array.isArray(parsed?.players) ? parsed.players : [],
      lobby: migrateLobby(parsed?.lobby),
    };
  } catch (error) {
    if (error && error.code !== "ENOENT") {
      console.error("Failed to read the custom game roster:", error);
    }
    return { ...DEFAULT_CUSTOMS };
  }
}

async function saveCustoms(state) {
  if (!customsFilePath) return;
  try {
    await fs.promises.mkdir(path.dirname(customsFilePath), { recursive: true });
    await fs.promises.writeFile(customsFilePath, JSON.stringify(state, null, 2), "utf-8");
  } catch (error) {
    console.error("Failed to persist the custom game roster:", error);
  }
}

function sendLoginStatus(payload) {
  if (!mainWindow) return;
  mainWindow.webContents.send("lol:login-status", payload);
}

function sendReadyStatus(payload) {
  if (!mainWindow) return;
  mainWindow.webContents.send("lol:ready-status", payload);
}

function sendChampionSelectStatus(payload) {
  if (!mainWindow) return;
  mainWindow.webContents.send("lol:champion-select-status", payload);
}

function sendToRenderer(channel, payload) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    mainWindow.webContents.send(channel, payload);
  } catch (error) {
    // window is closing
  }
}

function registerIpcHandlers() {
  if (ipcRegistered) return;
  ipcRegistered = true;
  if (!riotClient) {
    // Riot Client (launcher) API — used only to press "Play" after a one-click login
    riotClient = new RiotClientApi({ log: (...args) => console.log("[RiotClient]", ...args) });
  }
  if (!loginManager) {
    loginManager = new LoginManager(sendLoginStatus, { riotClient });
  }
  if (!lcu) {
    // Shared League client connection: status, gameflow, lobby, champ select, end of game, live game
    lcu = createLcu({
      ipcMain,
      getLeaguePath: () => settings.leaguePath || "",
      getSettings: () => settings.lcu,
      saveSettings: async (next) => {
        settings.lcu = next;
        await saveSettings();
      },
      send: sendToRenderer,
    });
    clientActions = new ClientActions(lcu.connection, lcu.session);
  }
  if (!readyCheckService) {
    readyCheckService = new ReadyCheckService(sendReadyStatus, lcu.connection);
    readyCheckService.setAutoAcceptEnabled(settings.autoAcceptEnabled);
    readyCheckService.start();
  }
  if (!championSelectService) {
    championSelectService = new ChampionSelectService(sendChampionSelectStatus, lcu.connection, {
      isInChampSelect: () => lcu.activity.get().phase === "ChampSelect",
    });
    // Restore the persisted auto pick/ban configuration (lists, or the first version's single pick and ban)
    championSelectService.setAutoPickBanSettings(settings.championSelect || {});
    championSelectService.start();
  }
  if (!autopilot) {
    // Queue autopilot: opens the lobby, sets the roles, queues, and plays again between games
    autopilot = new AutopilotService(lcu.connection, lcu.activity, {
      sendStatus: (status) => sendToRenderer("lol:autopilot-status", status),
      log: (...args) => console.log("[Autopilot]", ...args),
    });
    autopilot.setSettings(settings.autopilot || {});
    autopilot.start();
  }
  lcu.start();

  // Queue autopilot
  ipcMain.handle("lol:autopilot:get", async () => ({ settings: autopilot.getSettings(), status: autopilot.getStatus() }));
  ipcMain.handle("lol:autopilot:set-settings", async (_event, patch) => {
    const next = autopilot.setSettings(patch || {});
    settings.autopilot = next;
    await saveSettings();
    return next;
  });
  ipcMain.handle("lol:autopilot:start", async (_event, options) => autopilot.startSession(options && typeof options === "object" ? options : {}));
  ipcMain.handle("lol:autopilot:stop", async () => autopilot.stopSession());
  ipcMain.handle("lol:autopilot:queues", async () => {
    const usable = lcu.connection.isConnected() && !lcu.connection.restricted;
    return queueApi.availableQueues(usable ? lcu.connection : null);
  });

  ipcMain.handle("app:version:get", async () => {
    // In development app.getVersion() reports Electron's own version; prefer the project's.
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf-8"));
      if (pkg && typeof pkg.version === "string") return pkg.version;
    } catch (error) {
      // fall through
    }
    return app.getVersion();
  });

  ipcMain.handle("lol:client-status:get", async () => {
    if (!clientActions) {
      return { clientRunning: false, loggedIn: false };
    }
    return clientActions.getClientStatus();
  });

  ipcMain.handle("lol:client:logout", async () => {
    if (!clientActions) {
      throw new Error("League client services not initialized");
    }
    return await clientActions.logout();
  });

  ipcMain.handle("lol:path:get", async () => {
    return settings.leaguePath || null;
  });

  ipcMain.handle("lol:path:set", async (_event, nextPath) => {
    settings.leaguePath = typeof nextPath === "string" ? nextPath : "";
    await saveSettings();
    if (readyCheckService) {
      readyCheckService.setLeaguePath(settings.leaguePath);
    }
    if (championSelectService) {
      championSelectService.setLeaguePath(settings.leaguePath);
    }
    void refreshTray();
    return settings.leaguePath || null;
  });

  ipcMain.handle("riot:apikey:get", async () => {
    return settings.riotApiKey || null;
  });

  ipcMain.handle("riot:apikey:set", async (event, nextKey) => {
    settings.riotApiKey = typeof nextKey === "string" ? nextKey : "";
    await saveSettings();
    return settings.riotApiKey || null;
  });

  ipcMain.handle("lol:path:select", async () => {
    const browser = BrowserWindow.getFocusedWindow() || mainWindow;
    const result = await dialog.showOpenDialog(browser, {
      title: "Sélectionner RiotClientServices.exe",
      properties: ["openFile"],
      filters: [
        {
          name: "Riot Client",
          extensions: ["exe"],
        },
      ],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    const selectedPath = result.filePaths[0];
    settings.leaguePath = selectedPath;
    await saveSettings();
    if (readyCheckService) {
      readyCheckService.setLeaguePath(settings.leaguePath);
    }
    if (championSelectService) {
      championSelectService.setLeaguePath(settings.leaguePath);
    }
    void refreshTray();
    return selectedPath;
  });

  ipcMain.handle("lol:auto-accept:get", async () => {
    return !!settings.autoAcceptEnabled;
  });

  ipcMain.handle("lol:auto-accept:set", async (_event, enabled) => {
    settings.autoAcceptEnabled = !!enabled;
    await saveSettings();
    if (readyCheckService) {
      readyCheckService.setAutoAcceptEnabled(settings.autoAcceptEnabled);
    }
    return settings.autoAcceptEnabled;
  });

  // Background theme handlers
  ipcMain.handle("app:background:get", async () => {
    return {
      theme: settings.backgroundTheme || "dark",
      customColor: settings.customBackgroundColor || "#0d0f1a",
    };
  });

  ipcMain.handle("app:background:set", async (_event, { theme, customColor }) => {
    settings.backgroundTheme = theme || "dark";
    if (customColor) {
      settings.customBackgroundColor = customColor;
    }
    await saveSettings();
    return {
      theme: settings.backgroundTheme,
      customColor: settings.customBackgroundColor,
    };
  });

  ipcMain.handle("lol:account:login", async (_event, payload) => {
    if (!payload || typeof payload !== "object") {
      throw new Error("Informations de compte invalides.");
    }

    const { accountId, login, password, region } = payload;

    await loginManager.login({
      accountId,
      login,
      password,
      region,
      leaguePath: settings.leaguePath,
    });
  });

  ipcMain.handle("app:quit", async () => {
    app.isQuitting = true;
    app.quit();
  });

  // Refresh League Client (kill GPU process to force UI reload)
  ipcMain.handle("lol:client:refresh", async () => {
    try {
      return await refreshLeagueClient(lcu ? lcu.connection : null);
    } catch (error) {
      console.error("Failed to refresh League client:", error);
      throw error;
    }
  });

  // Availability status handler
  ipcMain.handle("lol:set-availability", async (_event, status) => {
    if (!clientActions) {
      throw new Error("League client services not initialized");
    }
    try {
      return await clientActions.setAvailability(status);
    } catch (error) {
      console.error("Failed to set availability:", error);
      throw error;
    }
  });

  // Champion select auto-pick/ban handlers
  ipcMain.handle("lol:champion-select:set-settings", async (_event, payload) => {
    if (!championSelectService) {
      throw new Error("Champion select service not initialized");
    }
    try {
      // Lists per role and bans, or the first version's single pick and ban — both are accepted
      championSelectService.setAutoPickBanSettings(payload && typeof payload === "object" ? payload : {});
      settings.championSelect = championSelectService.getAutoPickBanSettings();
      await saveSettings();
      return { success: true, settings: settings.championSelect };
    } catch (error) {
      console.error("Failed to set champion select settings:", error);
      throw error;
    }
  });

  ipcMain.handle("lol:champion-select:get-settings", async () => {
    if (!championSelectService) {
      return { enabled: false, pickChampionId: null, banChampionId: null };
    }
    return championSelectService.getAutoPickBanSettings();
  });

  // Test endpoint for ranked stats / decay info
  ipcMain.handle("lol:ranked-stats:get", async () => {
    if (!clientActions) {
      throw new Error("League client services not initialized");
    }
    return await clientActions.getRankedStats();
  });

  // Get decay info for currently connected account
  ipcMain.handle("lol:decay-info:get", async () => {
    if (!clientActions) {
      throw new Error("League client services not initialized");
    }
    return await clientActions.getDecayInfo();
  });

  // Get decay info with summoner identification (to match with stored accounts)
  ipcMain.handle("lol:decay-info-with-summoner:get", async () => {
    if (!clientActions) {
      throw new Error("League client services not initialized");
    }
    return await clientActions.getDecayInfoWithSummoner();
  });

  // Encryption handlers
  ipcMain.handle("encrypt:account", async (_event, account) => {
    try {
      return encryptAccount(account);
    } catch (error) {
      console.error("Failed to encrypt account:", error);
      throw error;
    }
  });

  ipcMain.handle("decrypt:account", async (_event, encryptedAccount) => {
    try {
      return decryptAccount(encryptedAccount);
    } catch (error) {
      console.error("Failed to decrypt account:", error);
      throw error;
    }
  });

  // Custom game roster storage
  ipcMain.handle("customs:get", async () => {
    try {
      return await loadCustoms();
    } catch (error) {
      console.error("Failed to get the custom game roster:", error);
      return { ...DEFAULT_CUSTOMS };
    }
  });

  ipcMain.handle("customs:save", async (_event, state) => {
    const next = {
      ...DEFAULT_CUSTOMS,
      ...(state && typeof state === "object" ? state : {}),
      players: Array.isArray(state?.players) ? state.players : [],
      lobby: migrateLobby(state?.lobby),
      updatedAt: new Date().toISOString(),
    };
    await saveCustoms(next);
    return next;
  });

  // Accounts storage handlers
  ipcMain.handle("accounts:get", async () => {
    try {
      const accounts = await loadAccounts();
      // Decrypt accounts before returning (encryption is synchronous: no promise per account)
      return accounts.map((acc) => decryptAccount(acc));
    } catch (error) {
      console.error("Failed to get accounts:", error);
      return [];
    }
  });

  ipcMain.handle("accounts:save", async (_event, accounts) => {
    try {
      // Encrypt accounts before saving
      const encrypted = accounts.map((acc) => encryptAccount(acc));
      await saveAccounts(encrypted);
      return { success: true };
    } catch (error) {
      console.error("Failed to save accounts:", error);
      throw error;
    }
  });

  ipcMain.handle("accounts:add", async (_event, account) => {
    try {
      const accounts = await loadAccounts();
      const encrypted = encryptAccount(account);
      accounts.push(encrypted);
      await saveAccounts(accounts);
      return { success: true };
    } catch (error) {
      console.error("Failed to add account:", error);
      throw error;
    }
  });

  ipcMain.handle("accounts:update", async (_event, updatedAccount) => {
    try {
      const accounts = await loadAccounts();
      const index = accounts.findIndex((a) => a.id === updatedAccount.id);
      if (index !== -1) {
        const encrypted = encryptAccount(updatedAccount);
        accounts[index] = encrypted;
        await saveAccounts(accounts);
      }
      return { success: true };
    } catch (error) {
      console.error("Failed to update account:", error);
      throw error;
    }
  });

  ipcMain.handle("accounts:delete", async (_event, accountId) => {
    try {
      const accounts = await loadAccounts();
      const filtered = accounts.filter((a) => a.id !== accountId);
      await saveAccounts(filtered);
      return { success: true };
    } catch (error) {
      console.error("Failed to delete account:", error);
      throw error;
    }
  });

  // Migration handler: import accounts from localStorage (one-time migration)
  ipcMain.handle("accounts:migrate-from-localstorage", async (_event, localStorageAccounts) => {
    try {
      const existingAccounts = await loadAccounts();
      // Only migrate if file storage is empty
      if (existingAccounts.length === 0 && localStorageAccounts.length > 0) {
        // Accounts from localStorage are already encrypted, save directly
        await saveAccounts(localStorageAccounts);
        return { migrated: true, count: localStorageAccounts.length };
      }
      return { migrated: false, count: 0 };
    } catch (error) {
      console.error("Failed to migrate accounts:", error);
      throw error;
    }
  });
}

app.whenReady().then(async () => {
  // Required for native notifications on Windows
  app.setAppUserModelId("lol.account.manager");
  settingsFilePath = path.join(app.getPath("userData"), "settings.json");
  accountsFilePath = path.join(app.getPath("userData"), "accounts.json");
  customsFilePath = path.join(app.getPath("userData"), "customs.json");
  await loadSettings();
  registerIpcHandlers();
  createWindow();
  createTray();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

function stopServices() {
  if (readyCheckService) readyCheckService.stop();
  if (championSelectService) championSelectService.stop();
  if (lcu) {
    lcu.stop();
    lcu = null;
  }
}

app.on("window-all-closed", () => {
  stopServices();
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("quit", () => {
  if (server) {
    server.close();
  }
  stopServices();
});

