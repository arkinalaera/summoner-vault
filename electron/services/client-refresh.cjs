const { exec } = require("child_process");
const util = require("util");

const execPromise = util.promisify(exec);

/**
 * Refreshes the League of Legends client by killing the GPU process.
 * This forces the client to reload its renderer without closing the entire client.
 *
 * Target process: LeagueClientUxRender.exe with --type=gpu-process argument
 */
async function refreshLeagueClient() {
  try {
    // Use WMIC to find the specific process with --type=gpu-process in command line
    const { stdout } = await execPromise(
      'wmic process where "name=\'LeagueClientUxRender.exe\'" get ProcessId,CommandLine /format:csv',
      { windowsHide: true }
    );

    // Parse the CSV output to find the GPU process
    const lines = stdout.trim().split("\n").filter(line => line.trim());

    // Skip header line (first non-empty line after filtering)
    let gpuProcessId = null;

    for (const line of lines) {
      // CSV format: Node,CommandLine,ProcessId
      if (line.includes("--type=gpu-process")) {
        // Extract the ProcessId (last column)
        const parts = line.split(",");
        const pid = parts[parts.length - 1]?.trim();
        if (pid && !isNaN(parseInt(pid))) {
          gpuProcessId = parseInt(pid);
          break;
        }
      }
    }

    if (!gpuProcessId) {
      throw new Error("League Client GPU process not found. Make sure the client is running.");
    }

    console.log("[ClientRefresh] Found GPU process with PID:", gpuProcessId);

    // Kill the specific process by PID
    await execPromise(`taskkill /PID ${gpuProcessId} /F`, { windowsHide: true });

    console.log("[ClientRefresh] Successfully killed GPU process. Client should refresh.");

    return {
      success: true,
      message: "Client refreshed successfully",
      pid: gpuProcessId
    };
  } catch (error) {
    console.error("[ClientRefresh] Error:", error);

    // Check if the error is because the process wasn't found
    if (error.message?.includes("not found") || error.stderr?.includes("not found")) {
      throw new Error("League Client is not running or GPU process not found.");
    }

    throw error;
  }
}

module.exports = {
  refreshLeagueClient,
};