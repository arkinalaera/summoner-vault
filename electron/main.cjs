// electron/main.cjs
const { app, BrowserWindow, ipcMain, dialog, Menu, Tray } = require("electron");
const path = require("path");
const fs = require("fs");
const http = require("http");
const handler = require("serve-handler");
const { LoginManager } = require("./services/login-manager.cjs");
const { ReadyCheckService } = require("./services/ready-check.cjs");
const { ChampionSelectService } = require("./services/champion-select.cjs");
const { encryptAccount, decryptAccount } = require("./utils/encryption.cjs");
const { refreshLeagueClient } = require("./services/client-refresh.cjs");

let mainWindow;
let tray;
let server;
let settingsFilePath = "";
let accountsFilePath = "";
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
};
let ipcRegistered = false;
let loginManager;
let readyCheckService;
let championSelectService;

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

function createTray() {
  const iconPath = path.join(rootDir, "resources", "favicon.ico");
  tray = new Tray(iconPath);

  const contextMenu = Menu.buildFromTemplate([
    {
      label: "Open",
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      type: "separator",
    },
    {
      label: "Quit",
      click: () => {
        app.isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setToolTip("Summoner Vault");
  tray.setContextMenu(contextMenu);

  // Double-clic sur l'icône pour afficher la fenêtre
  tray.on("double-click", () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

async function loadSettings() {
  if (!settingsFilePath) return;
  try {
    const raw = await fs.promises.readFile(settingsFilePath, "utf-8");
    const parsed = JSON.parse(raw);
    settings = {
      ...settings,
      ...parsed,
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

// Accounts file-based storage
async function loadAccounts() {
  if (!accountsFilePath) return [];
  try {
    const raw = await fs.promises.readFile(accountsFilePath, "utf-8");
    return JSON.parse(raw);
  } catch (error) {
    if (error && error.code !== "ENOENT") {
      console.error("Failed to read accounts:", error);
    }
    return [];
  }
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
  } catch (error) {
    console.error("Failed to persist accounts:", error);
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

function sendDecayUpdate(payload) {
  if (!mainWindow) return;
  mainWindow.webContents.send("lol:decay-update", payload);
}

function sendClientStatus(payload) {
  if (!mainWindow) return;
  mainWindow.webContents.send("lol:client-status", payload);
}

function registerIpcHandlers() {
  if (ipcRegistered) return;
  ipcRegistered = true;
  if (!loginManager) {
    loginManager = new LoginManager(sendLoginStatus);
  }
  if (!readyCheckService) {
    readyCheckService = new ReadyCheckService(sendReadyStatus, sendDecayUpdate, sendClientStatus);
    readyCheckService.setLeaguePath(settings.leaguePath);
    readyCheckService.setAutoAcceptEnabled(settings.autoAcceptEnabled);
    readyCheckService.start();
  }
  if (!championSelectService) {
    championSelectService = new ChampionSelectService(sendChampionSelectStatus);
    championSelectService.setLeaguePath(settings.leaguePath);
    // Restore the persisted auto pick/ban configuration
    const persisted = settings.championSelect || {};
    championSelectService.setAutoPickBanSettings({
      enabled: !!persisted.enabled,
      pickChampionId: persisted.pickChampionId || null,
      banChampionId: persisted.banChampionId || null,
    });
    championSelectService.start();
  }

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
    if (!readyCheckService) {
      return { clientRunning: false, loggedIn: false };
    }
    return readyCheckService.getClientStatus();
  });

  ipcMain.handle("lol:client:logout", async () => {
    if (!readyCheckService) {
      throw new Error("Ready check service not initialized");
    }
    return await readyCheckService.logout();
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
      return await refreshLeagueClient();
    } catch (error) {
      console.error("Failed to refresh League client:", error);
      throw error;
    }
  });

  // Availability status handler
  ipcMain.handle("lol:set-availability", async (_event, status) => {
    if (!readyCheckService) {
      throw new Error("Ready check service not initialized");
    }
    try {
      return await readyCheckService.setAvailability(status);
    } catch (error) {
      console.error("Failed to set availability:", error);
      throw error;
    }
  });

  // Champion select auto-pick/ban handlers
  ipcMain.handle("lol:champion-select:set-settings", async (_event, { accountId, enabled, pickChampionId, banChampionId }) => {
    if (!championSelectService) {
      throw new Error("Champion select service not initialized");
    }
    try {
      championSelectService.setAutoPickBanSettings({
        enabled,
        pickChampionId,
        banChampionId,
      });
      settings.championSelect = {
        enabled: !!enabled,
        pickChampionId: pickChampionId || null,
        banChampionId: banChampionId || null,
      };
      await saveSettings();
      return { success: true };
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
    if (!readyCheckService) {
      throw new Error("Ready check service not initialized");
    }
    return await readyCheckService.getRankedStats();
  });

  // Get decay info for currently connected account
  ipcMain.handle("lol:decay-info:get", async () => {
    if (!readyCheckService) {
      throw new Error("Ready check service not initialized");
    }
    return await readyCheckService.getDecayInfo();
  });

  // Get decay info with summoner identification (to match with stored accounts)
  ipcMain.handle("lol:decay-info-with-summoner:get", async () => {
    if (!readyCheckService) {
      throw new Error("Ready check service not initialized");
    }
    return await readyCheckService.getDecayInfoWithSummoner();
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

  // Accounts storage handlers
  ipcMain.handle("accounts:get", async () => {
    try {
      const accounts = await loadAccounts();
      // Decrypt accounts before returning
      const decrypted = await Promise.all(
        accounts.map((acc) => decryptAccount(acc))
      );
      return decrypted;
    } catch (error) {
      console.error("Failed to get accounts:", error);
      return [];
    }
  });

  ipcMain.handle("accounts:save", async (_event, accounts) => {
    try {
      // Encrypt accounts before saving
      const encrypted = await Promise.all(
        accounts.map((acc) => encryptAccount(acc))
      );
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
  await loadSettings();
  registerIpcHandlers();
  createWindow();
  createTray();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (readyCheckService) {
    readyCheckService.stop();
  }
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("quit", () => {
  if (server) {
    server.close();
  }
  if (readyCheckService) {
    readyCheckService.stop();
  }
});

