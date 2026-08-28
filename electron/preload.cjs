const { contextBridge, ipcRenderer } = require("electron");

const API_CHANNELS = {
  selectLeaguePath: "lol:path:select",
  getLeaguePath: "lol:path:get",
  setLeaguePath: "lol:path:set",
  loginAccount: "lol:account:login",
  loginStatus: "lol:login-status",
  readyStatus: "lol:ready-status",
  championSelectStatus: "lol:champion-select-status",
  autoAcceptGet: "lol:auto-accept:get",
  autoAcceptSet: "lol:auto-accept:set",
  championSelectSetSettings: "lol:champion-select:set-settings",
  championSelectGetSettings: "lol:champion-select:get-settings",
  riotApiKeyGet: "riot:apikey:get",
  riotApiKeySet: "riot:apikey:set",
  encryptAccount: "encrypt:account",
  decryptAccount: "decrypt:account",
  appQuit: "app:quit",
  appVersionGet: "app:version:get",
  clientRefresh: "lol:client:refresh",
  clientLogout: "lol:client:logout",
  clientStatusGet: "lol:client-status:get",
  clientStatus: "lol:client-status",
  setAvailability: "lol:set-availability",
  rankedStatsGet: "lol:ranked-stats:get",
  decayInfoGet: "lol:decay-info:get",
  decayInfoWithSummonerGet: "lol:decay-info-with-summoner:get",
  decayUpdate: "lol:decay-update",
  backgroundGet: "app:background:get",
  backgroundSet: "app:background:set",
  // Accounts storage
  accountsGet: "accounts:get",
  accountsSave: "accounts:save",
  accountsAdd: "accounts:add",
  accountsUpdate: "accounts:update",
  accountsDelete: "accounts:delete",
  accountsMigrate: "accounts:migrate-from-localstorage",
};

function subscribe(channel, callback) {
  if (typeof callback !== "function") {
    return undefined;
  }
  const listener = (_event, payload) => {
    callback(payload);
  };
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

contextBridge.exposeInMainWorld("api", {
  selectLeaguePath() {
    return ipcRenderer.invoke(API_CHANNELS.selectLeaguePath);
  },
  getLeaguePath() {
    return ipcRenderer.invoke(API_CHANNELS.getLeaguePath);
  },
  setLeaguePath(nextPath) {
    return ipcRenderer.invoke(API_CHANNELS.setLeaguePath, nextPath);
  },
  loginAccount(payload) {
    return ipcRenderer.invoke(API_CHANNELS.loginAccount, payload);
  },
  getAutoAcceptEnabled() {
    return ipcRenderer.invoke(API_CHANNELS.autoAcceptGet);
  },
  setAutoAcceptEnabled(nextValue) {
    return ipcRenderer.invoke(API_CHANNELS.autoAcceptSet, nextValue);
  },
  getRiotApiKey() {
    return ipcRenderer.invoke(API_CHANNELS.riotApiKeyGet);
  },
  setRiotApiKey(nextKey) {
    return ipcRenderer.invoke(API_CHANNELS.riotApiKeySet, nextKey);
  },
  encryptAccount(account) {
    return ipcRenderer.invoke(API_CHANNELS.encryptAccount, account);
  },
  decryptAccount(encryptedAccount) {
    return ipcRenderer.invoke(API_CHANNELS.decryptAccount, encryptedAccount);
  },
  quitApp() {
    return ipcRenderer.invoke(API_CHANNELS.appQuit);
  },
  getAppVersion() {
    return ipcRenderer.invoke(API_CHANNELS.appVersionGet);
  },
  refreshClient() {
    return ipcRenderer.invoke(API_CHANNELS.clientRefresh);
  },
  logoutClient() {
    return ipcRenderer.invoke(API_CHANNELS.clientLogout);
  },
  getClientStatus() {
    return ipcRenderer.invoke(API_CHANNELS.clientStatusGet);
  },
  onClientStatus(callback) {
    return subscribe(API_CHANNELS.clientStatus, callback);
  },
  setAvailability(status) {
    return ipcRenderer.invoke(API_CHANNELS.setAvailability, status);
  },
  onLoginStatus(callback) {
    return subscribe(API_CHANNELS.loginStatus, callback);
  },
  onReadyStatus(callback) {
    return subscribe(API_CHANNELS.readyStatus, callback);
  },
  onChampionSelectStatus(callback) {
    return subscribe(API_CHANNELS.championSelectStatus, callback);
  },
  setChampionSelectSettings(settings) {
    return ipcRenderer.invoke(API_CHANNELS.championSelectSetSettings, settings);
  },
  getChampionSelectSettings() {
    return ipcRenderer.invoke(API_CHANNELS.championSelectGetSettings);
  },
  getRankedStats() {
    return ipcRenderer.invoke(API_CHANNELS.rankedStatsGet);
  },
  getDecayInfo() {
    return ipcRenderer.invoke(API_CHANNELS.decayInfoGet);
  },
  getDecayInfoWithSummoner() {
    return ipcRenderer.invoke(API_CHANNELS.decayInfoWithSummonerGet);
  },
  onDecayUpdate(callback) {
    return subscribe(API_CHANNELS.decayUpdate, callback);
  },
  getBackground() {
    return ipcRenderer.invoke(API_CHANNELS.backgroundGet);
  },
  setBackground(settings) {
    return ipcRenderer.invoke(API_CHANNELS.backgroundSet, settings);
  },
  // Accounts storage API
  getAccounts() {
    return ipcRenderer.invoke(API_CHANNELS.accountsGet);
  },
  saveAccounts(accounts) {
    return ipcRenderer.invoke(API_CHANNELS.accountsSave, accounts);
  },
  addAccount(account) {
    return ipcRenderer.invoke(API_CHANNELS.accountsAdd, account);
  },
  updateAccount(account) {
    return ipcRenderer.invoke(API_CHANNELS.accountsUpdate, account);
  },
  deleteAccount(accountId) {
    return ipcRenderer.invoke(API_CHANNELS.accountsDelete, accountId);
  },
  migrateAccountsFromLocalStorage(accounts) {
    return ipcRenderer.invoke(API_CHANNELS.accountsMigrate, accounts);
  },
});
