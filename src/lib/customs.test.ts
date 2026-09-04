import { describe, expect, it } from "vitest";
import type { RankTier } from "@/types/account";
import type { CustomPlayer } from "@/types/customs";
import type { LcuLobby, LcuLobbyMember } from "@/types/lcu";
import {
  DEFAULT_RATING,
  ROLE_ABBREVIATION,
  ANNOUNCE_WINDOW_MS,
  announceDecision,
  announcementText,
  canInvite,
  clampRating,
  formatRiotId,
  importablePlayers,
  invitePlan,
  parseRiotId,
  ratingFromTier,
} from "@/lib/customs";
import { generateSplits } from "@/lib/team-balancer";

function player(overrides: Partial<CustomPlayer> = {}): CustomPlayer {
  return { id: "p", name: "Player", rating: DEFAULT_RATING, ratingSource: "manual", roles: [], ...overrides };
}

describe("ratingFromTier", () => {
  it("maps the ladder onto the one-to-ten scale", () => {
    const expected: [RankTier, number][] = [
      ["Iron", 1],
      ["Bronze", 2],
      ["Silver", 3],
      ["Gold", 4],
      ["Platinum", 5],
      ["Emerald", 6],
      ["Diamond", 7],
      ["Master", 8],
      ["Grandmaster", 9],
      ["Challenger", 10],
    ];
    for (const [tier, rating] of expected) expect(ratingFromTier(tier)).toBe(rating);
  });

  it("has no opinion about an unranked player", () => {
    expect(ratingFromTier("Unranked")).toBeNull();
    expect(ratingFromTier(undefined)).toBeNull();
  });
});

describe("clampRating", () => {
  it("keeps ratings inside one to ten", () => {
    expect(clampRating(0)).toBe(1);
    expect(clampRating(11)).toBe(10);
    expect(clampRating(7)).toBe(7);
  });

  it("rounds fractional input to a whole step", () => {
    expect(clampRating(6.4)).toBe(6);
    expect(clampRating(6.5)).toBe(7);
  });

  it("falls back to the default for values that are not numbers", () => {
    expect(clampRating(Number.NaN)).toBe(DEFAULT_RATING);
  });
});

describe("parseRiotId", () => {
  it("splits a name and its tag", () => {
    expect(parseRiotId("Kayn#EUW")).toEqual({ gameName: "Kayn", tagLine: "EUW" });
  });

  it("trims the whitespace players paste in", () => {
    expect(parseRiotId("  Kayn # EUW  ")).toEqual({ gameName: "Kayn", tagLine: "EUW" });
  });

  it("accepts a bare name, which the client can still look up", () => {
    expect(parseRiotId("Kayn")).toEqual({ gameName: "Kayn", tagLine: "" });
  });

  it("keeps the spaces inside a name", () => {
    expect(parseRiotId("Le Petit Yordle#EUW")).toEqual({ gameName: "Le Petit Yordle", tagLine: "EUW" });
  });

  it("rejects input with no name to search for", () => {
    expect(parseRiotId("")).toBeNull();
    expect(parseRiotId("   ")).toBeNull();
    expect(parseRiotId("#EUW")).toBeNull();
    expect(parseRiotId(undefined)).toBeNull();
  });
});

describe("formatRiotId", () => {
  it("joins a name and tag back together", () => {
    expect(formatRiotId({ gameName: "Kayn", tagLine: "EUW" })).toBe("Kayn#EUW");
  });

  it("leaves a tagless name alone", () => {
    expect(formatRiotId({ gameName: "Kayn", tagLine: "" })).toBe("Kayn");
  });
});

describe("canInvite", () => {
  it("accepts a player the client has resolved", () => {
    expect(canInvite(player({ summonerId: 42 }))).toBe(true);
    expect(canInvite(player({ lcuPuuid: "abc" }))).toBe(true);
  });

  it("refuses a player who was never looked up", () => {
    expect(canInvite(player({ riotId: "Kayn#EUW" }))).toBe(false);
  });

  it("refuses a player known only to the Riot API", () => {
    // The two id spaces are different; a Riot puuid cannot address a client invitation.
    expect(canInvite(player({ puuid: "riot-side-id" }))).toBe(false);
  });
});

describe("invitePlan", () => {
  it("separates who can be invited from who cannot", () => {
    const players = [
      player({ id: "a", name: "Ada", summonerId: 1 }),
      player({ id: "b", name: "Bo", lcuPuuid: "bo-puuid" }),
      player({ id: "c", name: "Cy" }),
    ];

    const plan = invitePlan(players);

    expect(plan.invitable.map((p) => p.id)).toEqual(["a", "b"]);
    expect(plan.missing.map((p) => p.id)).toEqual(["c"]);
  });

  it("builds one invitation per resolved player, preferring the client's own id", () => {
    const plan = invitePlan([player({ id: "a", summonerId: 7, lcuPuuid: "a-puuid" }), player({ id: "b", lcuPuuid: "b-puuid" })]);

    expect(plan.invitations).toEqual([{ toSummonerId: 7 }, { toPuuid: "b-puuid" }]);
  });

  it("reports an empty plan for an empty roster", () => {
    const plan = invitePlan([]);

    expect(plan.invitations).toEqual([]);
    expect(plan.invitable).toEqual([]);
    expect(plan.missing).toEqual([]);
  });
});

describe("announcementText", () => {
  const roster: CustomPlayer[] = [
    player({ id: "p0", name: "Ada", rating: 8, roles: ["TOP"] }),
    player({ id: "p1", name: "Bo", rating: 7, roles: ["JUNGLE"] }),
    player({ id: "p2", name: "Cy", rating: 6, roles: ["MIDDLE"] }),
    player({ id: "p3", name: "Di", rating: 5, roles: ["BOTTOM"] }),
    player({ id: "p4", name: "Ed", rating: 4, roles: ["UTILITY"] }),
    player({ id: "p5", name: "Fi", rating: 8, roles: ["TOP"] }),
    player({ id: "p6", name: "Gu", rating: 7, roles: ["JUNGLE"] }),
    player({ id: "p7", name: "Ho", rating: 6, roles: ["MIDDLE"] }),
    player({ id: "p8", name: "Iv", rating: 5, roles: ["BOTTOM"] }),
    player({ id: "p9", name: "Jo", rating: 4, roles: ["UTILITY"] }),
  ];

  it("names every player on the side they were put", () => {
    const [split] = generateSplits(roster);

    const text = announcementText(split);

    for (const p of roster) expect(text).toContain(p.name);
    expect(text).toContain("BLUE");
    expect(text).toContain("RED");
  });

  it("shows each player's role", () => {
    const [split] = generateSplits(roster);

    const text = announcementText(split);

    for (const abbreviation of Object.values(ROLE_ABBREVIATION)) expect(text).toContain(abbreviation);
  });

  it("tells everyone to move themselves, because the client will not do it", () => {
    const [split] = generateSplits(roster);

    expect(announcementText(split).toLowerCase()).toContain("move yourself");
  });

  it("stays within the client's chat message limit", () => {
    const long = roster.map((p, i) => ({ ...p, name: `${"Extremely Long Player Name"}${i}` }));
    const [split] = generateSplits(long);

    expect(announcementText(split).length).toBeLessThanOrEqual(1000);
  });
});

describe("importablePlayers", () => {
  const member = (over: Partial<LcuLobbyMember> = {}): LcuLobbyMember => ({
    puuid: "puuid-x",
    summonerId: 1,
    name: "Kayn#EUW",
    iconId: 10,
    level: 100,
    teamId: 0,
    isLeader: false,
    isSpectator: false,
    isBot: false,
    botChampionId: 0,
    botDifficulty: "",
    ready: true,
    positions: [],
    isLocal: false,
    ...over,
  });

  const lobby = (members: LcuLobbyMember[], over: Partial<LcuLobby> = {}): LcuLobby =>
    ({ isCustom: false, members, team100: [], team200: [], spectators: [], ...over }) as LcuLobby;

  const ids = (i: number) => `new${i}`;

  it("brings in the humans standing in the lobby", () => {
    const result = importablePlayers(lobby([member({ puuid: "a", name: "Ada#EUW" }), member({ puuid: "b", name: "Bo#EUW" })]), [], ids);

    expect(result.toAdd.map((p) => p.riotId)).toEqual(["Ada#EUW", "Bo#EUW"]);
    expect(result.alreadyPresent).toBe(0);
    expect(result.noRoom).toBe(0);
  });

  it("splits the Riot ID so the label stays short", () => {
    const [added] = importablePlayers(lobby([member({ name: "Le Petit Yordle#EUW" })]), [], ids).toAdd;

    expect(added.name).toBe("Le Petit Yordle");
    expect(added.riotId).toBe("Le Petit Yordle#EUW");
  });

  it("accepts a member the client did not name, which is every lobby member", () => {
    // A real /lol-lobby/v2/lobby member carries no gameName, tagLine or summonerName —
    // only the ids. The name has to be resolved from the puuid afterwards.
    const [added] = importablePlayers(lobby([member({ name: "", puuid: "lcu-1", summonerId: 77 })]), [], ids).toAdd;

    expect(added.name).toBe("");
    expect(added.riotId).toBeUndefined();
    expect(added.lcuPuuid).toBe("lcu-1");
    expect(canInvite(added)).toBe(true);
  });

  it("carries the ids that make a player invitable", () => {
    const [added] = importablePlayers(lobby([member({ puuid: "lcu-1", summonerId: 77, level: 250 })]), [], ids).toAdd;

    expect(added.lcuPuuid).toBe("lcu-1");
    expect(added.summonerId).toBe(77);
    expect(added.summonerLevel).toBe(250);
    expect(canInvite(added)).toBe(true);
  });

  it("takes the roles the player already picked in their client", () => {
    const [added] = importablePlayers(lobby([member({ positions: ["MIDDLE", "TOP"] })]), [], ids).toAdd;

    expect(added.roles).toEqual(["MIDDLE", "TOP"]);
  });

  it("maps the client's own position names onto the app's roles", () => {
    const [added] = importablePlayers(lobby([member({ positions: ["BOTTOM", "SUPPORT"] })]), [], ids).toAdd;

    expect(added.roles).toEqual(["BOTTOM", "UTILITY"]);
  });

  it("leaves a player who picked nothing as a fill", () => {
    const [added] = importablePlayers(lobby([member({ positions: [] })]), [], ids).toAdd;

    expect(added.roles).toEqual([]);
  });

  it("drops a position the app has no role for", () => {
    const [added] = importablePlayers(lobby([member({ positions: ["MIDDLE", "NONSENSE"] })]), [], ids).toAdd;

    expect(added.roles).toEqual(["MIDDLE"]);
  });

  it("starts everyone at a rating the rank lookup may still replace", () => {
    const [added] = importablePlayers(lobby([member()]), [], ids).toAdd;

    expect(added.rating).toBe(DEFAULT_RATING);
    expect(added.ratingSource).toBe("rank");
  });

  it("skips bots", () => {
    const result = importablePlayers(lobby([member({ puuid: "a", name: "Ada#EUW" }), member({ puuid: "", name: "Bot", isBot: true })]), [], ids);

    expect(result.toAdd.map((p) => p.name)).toEqual(["Ada"]);
  });

  it("skips spectators, who are not playing", () => {
    const result = importablePlayers(lobby([member({ puuid: "a", name: "Ada#EUW" }), member({ puuid: "s", name: "Sam#EUW", isSpectator: true })]), [], ids);

    expect(result.toAdd.map((p) => p.name)).toEqual(["Ada"]);
  });

  it("lists a custom lobby member once, though the client reports them twice", () => {
    const ada = member({ puuid: "a", name: "Ada#EUW" });
    const bo = member({ puuid: "b", name: "Bo#EUW", teamId: 200 });
    const result = importablePlayers(lobby([ada, bo], { isCustom: true, team100: [ada], team200: [bo] }), [], ids);

    expect(result.toAdd).toHaveLength(2);
  });

  it("skips a player the roster already knows by client id", () => {
    const existing = [player({ id: "old", lcuPuuid: "a" })];
    const result = importablePlayers(lobby([member({ puuid: "a", name: "Ada#EUW" })]), existing, ids);

    expect(result.toAdd).toEqual([]);
    expect(result.alreadyPresent).toBe(1);
  });

  it("skips a player the roster already knows by summoner id", () => {
    const existing = [player({ id: "old", summonerId: 42 })];
    const result = importablePlayers(lobby([member({ puuid: "zz", summonerId: 42 })]), existing, ids);

    expect(result.toAdd).toEqual([]);
    expect(result.alreadyPresent).toBe(1);
  });

  it("skips a player the roster already knows by Riot ID, whatever the casing", () => {
    const existing = [player({ id: "old", riotId: "  ada#euw " })];
    const result = importablePlayers(lobby([member({ puuid: "zz", summonerId: 0, name: "Ada#EUW" })]), existing, ids);

    expect(result.toAdd).toEqual([]);
    expect(result.alreadyPresent).toBe(1);
  });

  it("never treats a missing summoner id as a match", () => {
    // The client reports 0 when it has no summoner id, and 0 must not equal 0.
    const existing = [player({ id: "old", summonerId: 0, riotId: "Someone#EUW" })];
    const result = importablePlayers(lobby([member({ puuid: "zz", summonerId: 0, name: "Ada#EUW" })]), existing, ids);

    expect(result.toAdd).toHaveLength(1);
    expect(result.alreadyPresent).toBe(0);
  });

  it("adds what fits and reports who did not", () => {
    const existing = Array.from({ length: 8 }, (_, i) => player({ id: `old${i}`, lcuPuuid: `old${i}` }));
    const members = Array.from({ length: 4 }, (_, i) => member({ puuid: `new${i}`, name: `New${i}#EUW` }));

    const result = importablePlayers(lobby(members), existing, ids);

    expect(result.toAdd).toHaveLength(2);
    expect(result.noRoom).toBe(2);
  });

  it("leaves the roster it was given untouched", () => {
    const existing = [player({ id: "old", lcuPuuid: "a", rating: 9 })];
    const snapshot = JSON.stringify(existing);

    importablePlayers(lobby([member({ puuid: "b", name: "Bo#EUW" })]), existing, ids);

    expect(JSON.stringify(existing)).toBe(snapshot);
  });

  it("handles a member shaped exactly as a real custom lobby reports one", () => {
    // Captured from a live client on 2026-09-02, ids replaced. Note the empty name and
    // the "FILL" preference: both broke the first version of this import.
    const real: LcuLobbyMember = {
      puuid: "00000000-0000-0000-0000-000000000000",
      summonerId: 12345678,
      name: "",
      iconId: 682,
      level: 607,
      teamId: 0,
      isLeader: true,
      isSpectator: false,
      isBot: false,
      botChampionId: 0,
      botDifficulty: "",
      ready: true,
      positions: ["TOP", "FILL"],
      isLocal: true,
    };
    // The client lists the same person in `members` and in the team bucket, with the
    // position preferences only on the latter.
    const result = importablePlayers(
      lobby([{ ...real, positions: [] }], { isCustom: true, team100: [real], team200: [] }),
      [],
      ids,
    );

    expect(result.toAdd).toHaveLength(1);
    const [added] = result.toAdd;
    expect(added.name).toBe("");
    expect(added.riotId).toBeUndefined();
    expect(added.lcuPuuid).toBe(real.puuid);
    expect(added.summonerId).toBe(12345678);
    expect(added.summonerLevel).toBe(607);
    expect(added.iconUrl).toContain("682");
    expect(canInvite(added)).toBe(true);
    // "FILL" is not a role — the player wants top and will take anything else.
    expect(added.roles).toEqual(["TOP"]);
  });

  it("has nothing to import without a lobby", () => {
    const result = importablePlayers(null, [], ids);

    expect(result).toEqual({ toAdd: [], alreadyPresent: 0, noRoom: 0 });
  });
});

describe("announceDecision", () => {
  const member = (over: Partial<LcuLobbyMember> = {}): LcuLobbyMember => ({
    puuid: "puuid-x",
    summonerId: 1,
    name: "Kayn#EUW",
    iconId: 10,
    level: 100,
    teamId: 0,
    isLeader: false,
    isSpectator: false,
    isBot: false,
    botChampionId: 0,
    botDifficulty: "",
    ready: true,
    positions: [],
    isLocal: false,
    ...over,
  });
  const lobby = (members: LcuLobbyMember[], over: Partial<LcuLobby> = {}): LcuLobby =>
    ({ isCustom: true, members, team100: [], team200: [], spectators: [], ...over }) as LcuLobby;

  const now = 1_000_000;
  const armed = { text: "teams", armedAt: now };

  it("does nothing without an armed announcement", () => {
    expect(announceDecision(null, lobby([]), { now })).toBe("idle");
  });

  it("waits while the lobby holds nobody but me", () => {
    expect(announceDecision(armed, lobby([member({ isLocal: true })]), { now })).toBe("wait");
  });

  it("waits for a human: bots and spectators do not count", () => {
    expect(announceDecision(armed, lobby([member({ isLocal: true }), member({ puuid: "b", isBot: true })]), { now })).toBe("wait");
    expect(announceDecision(armed, lobby([member({ isLocal: true }), member({ puuid: "s", isSpectator: true })]), { now })).toBe("wait");
  });

  it("posts once another player has joined", () => {
    expect(announceDecision(armed, lobby([member({ isLocal: true }), member({ puuid: "b", name: "Bo#EUW" })]), { now })).toBe("post");
  });

  it("reads the custom team buckets, where joined players actually show up", () => {
    const custom = lobby([], { team100: [member({ isLocal: true })], team200: [member({ puuid: "b", name: "Bo#EUW" })] });
    expect(announceDecision(armed, custom, { now })).toBe("post");
  });

  it("keeps waiting before the lobby has reached the app", () => {
    expect(announceDecision(armed, null, { now })).toBe("wait");
  });

  it("gives up once the lobby it was armed for is gone", () => {
    expect(announceDecision(armed, null, { now, lobbyWasSeen: true })).toBe("cancelled");
  });

  it("expires rather than firing hours later", () => {
    expect(announceDecision(armed, lobby([member({ isLocal: true })]), { now: now + ANNOUNCE_WINDOW_MS + 1 })).toBe("expired");
    // an expired announcement is dropped even when the lobby is finally full
    const full = lobby([member({ isLocal: true }), member({ puuid: "b", name: "Bo#EUW" })]);
    expect(announceDecision(armed, full, { now: now + ANNOUNCE_WINDOW_MS + 1 })).toBe("expired");
  });
});
