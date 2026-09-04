/**
 * Discovery of the League Client (LCU) connection credentials.
 *
 * The client exposes a local HTTPS API whose port and password change on every
 * launch. They can be read from two places:
 *   1. the `lockfile` written in the League of Legends install directory
 *      (`LeagueClient:<pid>:<port>:<password>:https`),
 *   2. the command line of `LeagueClientUx.exe` (`--app-port=… --remoting-auth-token=…`).
 *
 * The lockfile is preferred (cheap, no process spawn). `wmic` is deprecated and no
 * longer installed by default on recent Windows builds, so the process scan uses
 * PowerShell/CIM first and only falls back to `wmic`.
 */
const fs = require("fs");
const path = require("path");
const { exec } = require("child_process");

const EXEC_TIMEOUT_MS = 8000;
const DEFAULT_PROCESS_NAME = "LeagueClientUx";

/** Parses the content of a lockfile. Returns null when the format is not recognised. */
function parseLockfile(text) {
  if (typeof text !== "string") return null;
  const parts = text.trim().split(":");
  if (parts.length < 5) return null;
  const [name, pidRaw, portRaw, password, protocolRaw] = parts;
  const port = Number.parseInt(portRaw, 10);
  const pid = Number.parseInt(pidRaw, 10);
  if (!Number.isInteger(port) || port <= 0 || port > 65535 || !password) return null;
  const protocol = (protocolRaw || "https").trim().toLowerCase();
  return {
    name: name || "LeagueClient",
    pid: Number.isInteger(pid) && pid > 0 ? pid : 0,
    port,
    password: password.trim(),
    protocol: protocol === "http" ? "http" : "https",
  };
}

/** Extracts port / token / pid from a LeagueClientUx command line. */
function parseCommandLine(text) {
  if (typeof text !== "string") return null;
  const portMatch = text.match(/--app-port=["']?(\d+)/);
  const tokenMatch = text.match(/--remoting-auth-token=["']?([\w-]+)/);
  if (!portMatch || !tokenMatch) return null;
  const pidMatch = text.match(/--app-pid=["']?(\d+)/);
  const port = Number.parseInt(portMatch[1], 10);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return null;
  return {
    name: "LeagueClientUx",
    pid: pidMatch ? Number.parseInt(pidMatch[1], 10) : 0,
    port,
    password: tokenMatch[1],
    protocol: "https",
  };
}

/**
 * Candidate lockfile locations, most specific first.
 * `leaguePath` is the RiotClientServices.exe path configured in Settings (may be empty).
 */
function lockfileCandidates({ leaguePath, override, platform = process.platform } = {}) {
  const out = [];
  const push = (p) => {
    if (p && !out.includes(p)) out.push(p);
  };
  if (override) push(override);
  if (leaguePath && typeof leaguePath === "string") {
    const cleaned = leaguePath.replace(/"/g, "").trim();
    if (cleaned) {
      const dir = path.dirname(cleaned);
      // Riot Client lives next to the League of Legends folder: <root>/Riot Client/RiotClientServices.exe
      push(path.join(path.resolve(dir, "..", "League of Legends"), "lockfile"));
      // The user may have pointed at LeagueClient.exe directly
      push(path.join(dir, "lockfile"));
    }
  }
  if (platform === "win32") {
    push("C:\\Riot Games\\League of Legends\\lockfile");
    push("D:\\Riot Games\\League of Legends\\lockfile");
    if (process.env.ProgramFiles) push(path.join(process.env.ProgramFiles, "Riot Games", "League of Legends", "lockfile"));
    if (process.env["ProgramFiles(x86)"]) push(path.join(process.env["ProgramFiles(x86)"], "Riot Games", "League of Legends", "lockfile"));
  } else if (platform === "darwin") {
    push("/Applications/League of Legends.app/Contents/LoL/lockfile");
  }
  return out;
}

/** True when a process with this pid exists (EPERM counts as alive). */
function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return true; // unknown pid: cannot tell, assume alive
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return !!error && error.code === "EPERM";
  }
}

function execText(command, options = {}) {
  return new Promise((resolve) => {
    exec(command, { windowsHide: true, timeout: EXEC_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, ...options }, (error, stdout = "") => {
      if (error) return resolve(null);
      resolve(String(stdout));
    });
  });
}

/** Reads the command line of the LeagueClientUx process (null when not running / unsupported). */
async function readProcessCommandLine(processName = DEFAULT_PROCESS_NAME, platform = process.platform) {
  if (platform === "win32") {
    const query = `SELECT CommandLine FROM Win32_Process WHERE Name='${processName}.exe'`;
    const ps = await execText(`powershell -NoProfile -NonInteractive -Command "Get-CimInstance -Query \\"${query}\\" | Select-Object -ExpandProperty CommandLine"`);
    if (ps && /--app-port=/.test(ps)) return ps;
    const wmic = await execText(`wmic PROCESS WHERE name='${processName}.exe' GET commandline`);
    if (wmic && /--app-port=/.test(wmic)) return wmic;
    return null;
  }
  const ps = await execText(`ps -A -o args= | grep -i "${processName}" | grep -v grep`);
  if (ps && /--app-port=/.test(ps)) return ps;
  return null;
}

async function readFileSafe(file) {
  try {
    return await fs.promises.readFile(file, "utf8");
  } catch {
    return null;
  }
}

/**
 * Finds live LCU credentials.
 * @param {object} options
 * @param {string} [options.leaguePath] RiotClientServices.exe path from the settings
 * @param {string} [options.lockfileOverride] explicit lockfile path (tests / SV_LCU_LOCKFILE)
 * @param {boolean} [options.scanProcesses=true] allow the (slower) process scan
 * @returns {Promise<null | {port:number,password:string,pid:number,protocol:string,source:"lockfile"|"process",lockfile?:string,discoveredAt:number}>}
 */
async function discoverCredentials({ leaguePath, lockfileOverride, scanProcesses = true } = {}) {
  const override = lockfileOverride || process.env.SV_LCU_LOCKFILE || undefined;
  // An explicit override (tests, mock client) is exclusive: never fall back to a real client.
  const candidates = override ? [override] : lockfileCandidates({ leaguePath });
  for (const file of candidates) {
    const text = await readFileSafe(file);
    const parsed = parseLockfile(text);
    if (!parsed) continue;
    // A stale lockfile survives a crash; only trust it while its process is alive.
    if (!isProcessAlive(parsed.pid)) continue;
    return { ...parsed, source: "lockfile", lockfile: file, discoveredAt: Date.now() };
  }
  if (override || !scanProcesses) return null;
  const commandLine = await readProcessCommandLine();
  const parsed = parseCommandLine(commandLine);
  if (!parsed) return null;
  return { ...parsed, source: "process", discoveredAt: Date.now() };
}

module.exports = {
  parseLockfile,
  parseCommandLine,
  lockfileCandidates,
  isProcessAlive,
  readProcessCommandLine,
  discoverCredentials,
};
