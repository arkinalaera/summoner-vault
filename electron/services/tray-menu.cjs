/**
 * Tray context menu: Open, Connect ▸ (one entry per vault account), Quit.
 * Pure — builds the Electron menu template from plain data, so it is unit-tested without
 * Electron. The main process rebuilds it whenever the vault or the client path changes.
 */

/** "Main — Nasus Enjoyer#EUW (EUW)" */
function accountLabel(account) {
  const name = account.summonerName || account.login || account.id;
  const label = account.accountName ? `${account.accountName} — ${name}` : name;
  return account.region ? `${label} (${account.region})` : label;
}

/** Electron reads "&" as an accelerator marker in menu labels on Windows. */
function menuText(text) {
  return String(text).replace(/&/g, "&&");
}

/**
 * @param {object} options
 * @param {{ id: string, summonerName?: string, accountName?: string, region?: string, login?: string }[]} options.accounts
 * @param {boolean} options.canLogin false while the Riot client path is not set
 * @param {() => void} options.onOpen
 * @param {(accountId: string) => void} options.onConnect
 * @param {() => void} options.onQuit
 */
function trayMenuTemplate({ accounts, canLogin, onOpen, onConnect, onQuit }) {
  const sorted = [...(accounts || [])].sort((a, b) => (a.summonerName || "").toLowerCase().localeCompare((b.summonerName || "").toLowerCase()));
  let submenu;
  let enabled = true;
  if (sorted.length === 0) {
    enabled = false;
    submenu = [{ label: "No account in the vault", enabled: false }];
  } else if (!canLogin) {
    enabled = false;
    submenu = [{ label: "Set the Riot client path in Settings first", enabled: false }];
  } else {
    submenu = sorted.map((account) => ({ label: menuText(accountLabel(account)), click: () => onConnect(account.id) }));
  }
  return [
    { label: "Open", click: () => onOpen() },
    { label: "Connect", enabled, submenu },
    { type: "separator" },
    { label: "Quit", click: () => onQuit() },
  ];
}

module.exports = { trayMenuTemplate, accountLabel };
