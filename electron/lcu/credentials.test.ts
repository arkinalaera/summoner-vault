import { describe, expect, it } from "vitest";
import { lockfileCandidates, parseCommandLine, parseLockfile } from "./credentials.cjs";

describe("parseLockfile", () => {
  it("reads the five colon-separated fields", () => {
    expect(parseLockfile("LeagueClient:10696:56234:khb_Ab-12:https\n")).toEqual({
      name: "LeagueClient",
      pid: 10696,
      port: 56234,
      password: "khb_Ab-12",
      protocol: "https",
    });
  });

  it("rejects garbage and out-of-range ports", () => {
    expect(parseLockfile("")).toBeNull();
    expect(parseLockfile("LeagueClient:1:2")).toBeNull();
    expect(parseLockfile("LeagueClient:1:99999:pw:https")).toBeNull();
    expect(parseLockfile(undefined as unknown as string)).toBeNull();
  });
});

describe("parseCommandLine", () => {
  it("extracts port, token and pid from the LeagueClientUx arguments", () => {
    const line =
      '"C:\\Riot Games\\League of Legends\\LeagueClientUx.exe" --riotclient-auth-token=abc --riotclient-app-port=1234 --app-port=56234 --remoting-auth-token=khb_Ab-12 --app-pid=10696 --locale=en_GB';
    expect(parseCommandLine(line)).toEqual({ name: "LeagueClientUx", pid: 10696, port: 56234, password: "khb_Ab-12", protocol: "https" });
  });

  it("returns null without both port and token", () => {
    expect(parseCommandLine("LeagueClientUx.exe --app-port=1")).toBeNull();
    expect(parseCommandLine(null as unknown as string)).toBeNull();
  });
});

describe("lockfileCandidates", () => {
  it("derives the League folder from the Riot client path and keeps the override first", () => {
    const list = lockfileCandidates({ leaguePath: "D:\\Games\\Riot Games\\Riot Client\\RiotClientServices.exe", override: "X:\\lockfile", platform: "win32" });
    expect(list[0]).toBe("X:\\lockfile");
    expect(list[1].replace(/\//g, "\\")).toBe("D:\\Games\\Riot Games\\League of Legends\\lockfile");
    expect(list).toContain("C:\\Riot Games\\League of Legends\\lockfile");
    expect(new Set(list).size).toBe(list.length);
  });

  it("knows the macOS bundle location", () => {
    expect(lockfileCandidates({ platform: "darwin" })).toEqual(["/Applications/League of Legends.app/Contents/LoL/lockfile"]);
  });
});
