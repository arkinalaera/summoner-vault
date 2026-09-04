const { exec } = require("child_process");
const util = require("util");

const execPromise = util.promisify(exec);

/**
 * Reloads the League client interface.
 *
 * Preferred path: ask the Riot client itself to restart its UX process
 * (`POST /riotclient/kill-and-restart-ux`). Fallback (older behaviour): kill the
 * LeagueClientUxRender GPU process so the renderer restarts.
 */
async function refreshLeagueClient(connection) {
  if (connection && connection.isConnected() && !connection.restricted) {
    try {
      await connection.request({ method: "POST", path: "/riotclient/kill-and-restart-ux", timeout: 8000 });
      console.log("[ClientRefresh] UX restart requested through the client API.");
      return { success: true, message: "Client interface restarted", pid: 0, method: "lcu" };
    } catch (error) {
      console.warn("[ClientRefresh] kill-and-restart-ux failed, falling back to the GPU process:", error?.message || error);
    }
  }
  return killGpuProcess();
}

async function killGpuProcess() {
  if (process.platform !== "win32") {
    throw new Error("Reloading the client interface is only supported on Windows when the client API is unavailable.");
  }
  try {
    const { stdout } = await execPromise('wmic process where "name=\'LeagueClientUxRender.exe\'" get ProcessId,CommandLine /format:csv', { windowsHide: true });
    const lines = stdout.trim().split("\n").filter((line) => line.trim());
    let gpuProcessId = null;
    for (const line of lines) {
      if (line.includes("--type=gpu-process")) {
        const parts = line.split(",");
        const pid = parts[parts.length - 1]?.trim();
        if (pid && !Number.isNaN(parseInt(pid, 10))) {
          gpuProcessId = parseInt(pid, 10);
          break;
        }
      }
    }
    if (!gpuProcessId) {
      throw new Error("League Client GPU process not found. Make sure the client is running.");
    }
    console.log("[ClientRefresh] Found GPU process with PID:", gpuProcessId);
    await execPromise(`taskkill /PID ${gpuProcessId} /F`, { windowsHide: true });
    console.log("[ClientRefresh] Killed GPU process. Client should refresh.");
    return { success: true, message: "Client refreshed successfully", pid: gpuProcessId, method: "gpu-process" };
  } catch (error) {
    console.error("[ClientRefresh] Error:", error);
    if (error.message?.includes("not found") || error.stderr?.includes("not found")) {
      throw new Error("League Client is not running or GPU process not found.");
    }
    throw error;
  }
}

module.exports = { refreshLeagueClient };
