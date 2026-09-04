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
  trayLogin: "app:tray-login",
  // Queue autopilot
  autopilotGet: "lol:autopilot:get",
  autopilotSetSettings: "lol:autopilot:set-settings",
  autopilotStart: "lol:autopilot:start",
  autopilotStop: "lol:autopilot:stop",
  autopilotQueues: "lol:autopilot:queues",
  autopilotStatus: "lol:autopilot-status",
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
  // League client (LCU) integration
  lcuStatusGet: "lcu:status:get",
  lcuStatus: "lcu:status",
  lcuActivityGet: "lcu:activity:get",
  lcuActivity: "lcu:activity",
  lcuLiveGet: "lcu:live:get",
  lcuLive: "lcu:live",
  lcuGameEnded: "lcu:game-ended",
  lcuLastGameGet: "lcu:last-game:get",
  lcuSettingsGet: "lcu:settings:get",
  lcuSettingsSet: "lcu:settings:set",
  lcuSummonerLookup: "lcu:summoner:lookup",
  lcuRankedStatsGet: "lcu:ranked-stats:get",
  lcuMatchHistoryGet: "lcu:match-history:get",
  lcuMasteryGet: "lcu:mastery:get",
  lcuLobbyGameModes: "lcu:lobby:game-modes",
  lcuLobbyCreateCustom: "lcu:lobby:create-custom",
  lcuLobbyInvite: "lcu:lobby:invite",
  lcuLobbyAnnounce: "lcu:lobby:announce",
  lcuLobbyStartChampSelect: "lcu:lobby:start-champ-select",
  lcuLobbyLeave: "lcu:lobby:leave",
  // Custom game roster storage
  customsGet: "customs:get",
  customsSave: "customs:save",
  lcuClientShow: "lcu:client:show",
  lcuClientRestartUx: "lcu:client:restart-ux",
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
  onTrayLogin(callback) {
    return subscribe(API_CHANNELS.trayLogin, callback);
  },
  // Queue autopilot
  getAutopilot() {
    return ipcRenderer.invoke(API_CHANNELS.autopilotGet);
  },
  setAutopilotSettings(patch) {
    return ipcRenderer.invoke(API_CHANNELS.autopilotSetSettings, patch);
  },
  startAutopilot(options) {
    return ipcRenderer.invoke(API_CHANNELS.autopilotStart, options);
  },
  stopAutopilot() {
    return ipcRenderer.invoke(API_CHANNELS.autopilotStop);
  },
  getAutopilotQueues() {
    return ipcRenderer.invoke(API_CHANNELS.autopilotQueues);
  },
  onAutopilotStatus(callback) {
    return subscribe(API_CHANNELS.autopilotStatus, callback);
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
  // League client (LCU) integration
  getLcuStatus() {
    return ipcRenderer.invoke(API_CHANNELS.lcuStatusGet);
  },
  onLcuStatus(callback) {
    return subscribe(API_CHANNELS.lcuStatus, callback);
  },
  getLcuActivity() {
    return ipcRenderer.invoke(API_CHANNELS.lcuActivityGet);
  },
  onLcuActivity(callback) {
    return subscribe(API_CHANNELS.lcuActivity, callback);
  },
  getLcuLive() {
    return ipcRenderer.invoke(API_CHANNELS.lcuLiveGet);
  },
  onLcuLive(callback) {
    return subscribe(API_CHANNELS.lcuLive, callback);
  },
  onLcuGameEnded(callback) {
    return subscribe(API_CHANNELS.lcuGameEnded, callback);
  },
  getLcuLastGame() {
    return ipcRenderer.invoke(API_CHANNELS.lcuLastGameGet);
  },
  getLcuSettings() {
    return ipcRenderer.invoke(API_CHANNELS.lcuSettingsGet);
  },
  setLcuSettings(patch) {
    return ipcRenderer.invoke(API_CHANNELS.lcuSettingsSet, patch);
  },
  lcuLookupSummoner(payload) {
    return ipcRenderer.invoke(API_CHANNELS.lcuSummonerLookup, payload);
  },
  lcuGetRankedStats(payload) {
    return ipcRenderer.invoke(API_CHANNELS.lcuRankedStatsGet, payload);
  },
  lcuGetMatchHistory(payload) {
    return ipcRenderer.invoke(API_CHANNELS.lcuMatchHistoryGet, payload);
  },
  lcuGetMastery(payload) {
    return ipcRenderer.invoke(API_CHANNELS.lcuMasteryGet, payload);
  },
  lcuGetCustomGameModes() {
    return ipcRenderer.invoke(API_CHANNELS.lcuLobbyGameModes);
  },
  lcuCreateCustomLobby(payload) {
    return ipcRenderer.invoke(API_CHANNELS.lcuLobbyCreateCustom, payload);
  },
  lcuInviteToLobby(invitations) {
    return ipcRenderer.invoke(API_CHANNELS.lcuLobbyInvite, invitations);
  },
  lcuAnnounceTeams(text) {
    return ipcRenderer.invoke(API_CHANNELS.lcuLobbyAnnounce, text);
  },
  lcuStartChampSelect() {
    return ipcRenderer.invoke(API_CHANNELS.lcuLobbyStartChampSelect);
  },
  lcuLeaveLobby() {
    return ipcRenderer.invoke(API_CHANNELS.lcuLobbyLeave);
  },
  getCustoms() {
    return ipcRenderer.invoke(API_CHANNELS.customsGet);
  },
  saveCustoms(state) {
    return ipcRenderer.invoke(API_CHANNELS.customsSave, state);
  },
  lcuShowClient() {
    return ipcRenderer.invoke(API_CHANNELS.lcuClientShow);
  },
  lcuRestartClientUx() {
    return ipcRenderer.invoke(API_CHANNELS.lcuClientRestartUx);
  },
});
