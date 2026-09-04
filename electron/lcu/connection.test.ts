import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtures, startMockLcu } from "../../scripts/lcu-mock.cjs";
import { LcuConnection } from "./connection.cjs";
import { SessionWatcher } from "./session.cjs";
import { ActivityWatcher } from "./activity.cjs";
import { EndOfGameWatcher } from "./end-of-game.cjs";

/**
 * Integration of the connection layer against the mock client (scripts/lcu-mock.cjs):
 * lockfile discovery, TLS fallback, WebSocket events, end-of-game capture, reconnection and
 * the regional restriction. Needs `openssl` to mint the mock's self-signed certificate.
 */

const hasOpenssl = (() => {
  try {
    execFileSync("openssl", ["version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

type Mock = Awaited<ReturnType<typeof startMockLcu>>;

async function waitFor(predicate: () => boolean, timeoutMs = 15000, label = "condition"): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe.skipIf(!hasOpenssl)("LCU connection against the mock client", () => {
  let mock: Mock;
  let connection: LcuConnection;
  let session: SessionWatcher;
  let activity: ActivityWatcher;
  let endOfGame: EndOfGameWatcher;

  beforeAll(async () => {
    mock = await startMockLcu();
    connection = new LcuConnection({ lockfileOverride: mock.lockfile, log: () => {} });
    session = new SessionWatcher(connection);
    activity = new ActivityWatcher(connection, session, { throttleMs: 10 });
    endOfGame = new EndOfGameWatcher(connection, activity, session);
    session.start();
    activity.start();
    endOfGame.start();
    connection.start();
    await waitFor(() => session.getStatus().loggedIn, 15000, "login");
  }, 30000);

  afterAll(async () => {
    connection.stop();
    await mock.close();
  });

  it("discovers the lockfile, falls back to unverified TLS for a non-Riot certificate and identifies the summoner", () => {
    const status = session.getStatus();
    expect(status.state).toBe("connected");
    expect(status.source).toBe("lockfile");
    expect(status.wsConnected).toBe(true);
    expect(status.tlsMode).toBe("insecure");
    expect(status.summoner?.riotId).toBe("Nasus Enjoyer#EUW");
    expect(status.region).toBe("EUW");
    expect(status.platformId).toBe("EUW1");
    expect(status.restricted).toBe(false);
  });

  it("follows lobby and gameflow events through the WebSocket", async () => {
    mock.setLobby(fixtures.CUSTOM_LOBBY);
    mock.setPhase("Lobby", { isCustom: true });
    await waitFor(() => activity.get().phase === "Lobby" && !!activity.get().lobby, 5000, "lobby");
    const lobby = activity.get().lobby!;
    expect(lobby.isCustom).toBe(true);
    expect(lobby.customName).toBe("Friday scrim");
    expect(lobby.team100.map((m) => m.name)).toEqual(["Nasus Enjoyer#EUW", "Faker Wannabe#KR1"]);
    expect(lobby.team200.some((m) => m.isBot)).toBe(true);
    expect(lobby.members.find((m) => m.isLocal)?.puuid).toBe("puuid-main");

    mock.setChampSelect(fixtures.CHAMP_SELECT);
    mock.setPhase("ChampSelect");
    await waitFor(() => activity.get().phase === "ChampSelect" && !!activity.get().champSelect, 5000, "champ select");
    const cs = activity.get().champSelect!;
    expect(cs.myTeam.find((p) => p.isLocal)?.championId).toBe(103);
    expect(cs.myTeam[0].hidden).toBe(true);
    expect(cs.theirTeam[0]).not.toHaveProperty("puuid");
    expect(cs.localAction?.type).toBe("pick");
  });

  it("ignores child-resource events such as the periodic summoner JWT refresh", async () => {
    // The real client delivers `/lol-summoner/v1/current-summoner/jwt` (a bare JWT string) under the
    // current-summoner subscription; it used to be read as "no summoner" → "not signed in".
    mock.broadcast("/lol-summoner/v1/current-summoner/jwt", "eyJhbGciOiJSUzI1NiJ9.fake.jwt", "Update");
    mock.broadcast("/lol-lobby/v2/lobby/members", [{ summonerName: "child payload" }], "Update");
    await new Promise((r) => setTimeout(r, 400));
    expect(session.getStatus().loggedIn).toBe(true);
    expect(session.getStatus().summoner?.riotId).toBe("Nasus Enjoyer#EUW");
    expect(activity.get().lobby?.customName).toBe("Friday scrim");

    // A partial update (no puuid) is verified with a request instead of signing the player out
    mock.broadcast("/lol-summoner/v1/current-summoner", { summonerLevel: 313 }, "Update");
    await new Promise((r) => setTimeout(r, 1200));
    expect(session.getStatus().loggedIn).toBe(true);
  });

  it("captures the end of game with the post-game ranked standing", async () => {
    const captured = new Promise<Record<string, unknown>>((resolve) => endOfGame.once("game-ended", resolve));
    mock.setChampSelect(null);
    mock.setEndOfGame(fixtures.endOfGame({ gameId: 7000001, custom: true }), { ranked: fixtures.rankedStats({ lp: 72 }), masteryUpdate: { championId: 103, grade: "S", score: 9, pointsGained: 812 } });
    mock.setPhase("EndOfGame", { gameId: 7000001, isCustom: true });
    const payload = (await captured) as { eog: { gameId: number; isCustom: boolean; localWon: boolean }; ranked: { solo: { leaguePoints: number } }; mastery: { grade: string }; platformId: string };
    expect(payload.eog.gameId).toBe(7000001);
    expect(payload.eog.isCustom).toBe(true);
    expect(payload.eog.localWon).toBe(true);
    expect(payload.ranked.solo.leaguePoints).toBe(72);
    expect(payload.mastery.grade).toBe("S");
    expect(payload.platformId).toBe("EUW1");
    expect(endOfGame.getLast()).toBe(payload);
  }, 20000);

  it("reconnects after the client restarts on another port", async () => {
    const dir = mock.dir;
    await mock.close();
    await waitFor(() => connection.getState().state === "disconnected", 15000, "disconnect");
    expect(session.getStatus().loggedIn).toBe(false);
    mock = await startMockLcu({ dir });
    await waitFor(() => connection.isConnected() && session.getStatus().loggedIn, 20000, "reconnect");
    expect(session.getStatus().summoner?.riotId).toBe("Nasus Enjoyer#EUW");
  }, 40000);

  it("disables client features for players in Korea", async () => {
    const krMock = await startMockLcu({ region: "KR" });
    const krConnection = new LcuConnection({ lockfileOverride: krMock.lockfile, log: () => {} });
    const krSession = new SessionWatcher(krConnection);
    krSession.start();
    krConnection.start();
    try {
      await waitFor(() => krSession.getStatus().restricted, 15000, "restriction");
      expect(krConnection.restricted).toBe(true);
      expect(krSession.getStatus().loggedIn).toBe(false);
      await expect(krConnection.request({ path: "/lol-summoner/v1/current-summoner" })).rejects.toMatchObject({ code: "RESTRICTED" });
    } finally {
      krConnection.stop();
      await krMock.close();
    }
  }, 30000);
});
