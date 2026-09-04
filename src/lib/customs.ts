import type { RankTier } from "@/types/account";
import type { Role } from "@/types/stats";
import type { CustomLobbyInvitation, CustomPlayer } from "@/types/customs";
import type { LcuLobby, LcuLobbyMember } from "@/types/lcu";
import { normalizeRole } from "@/lib/lcu";
import { getProfileIconUrl } from "@/lib/ddragon";
import { ROSTER_SIZE } from "@/lib/team-balancer";
import { TIER_ORDER, tierIndex } from "@/lib/rank";
import type { BalancedSplit } from "@/lib/team-balancer";

/**
 * Pure helpers around the custom game roster: turning a rank into a starting rating,
 * reading Riot IDs the way people actually type them, deciding who can be invited,
 * and writing the team sheet that goes into the lobby chat.
 */

export const MIN_RATING = 1;
export const MAX_RATING = 10;
/** Where an unrated player starts: the middle of the scale. */
export const DEFAULT_RATING = 5;

/** The client refuses very long chat messages; the team sheet is trimmed to fit. */
export const MAX_CHAT_MESSAGE = 1000;

export const ROLE_ABBREVIATION: Record<Exclude<Role, "UNKNOWN">, string> = {
  TOP: "TOP",
  JUNGLE: "JGL",
  MIDDLE: "MID",
  BOTTOM: "ADC",
  UTILITY: "SUP",
};

export function roleLabel(role: Role): string {
  return ROLE_ABBREVIATION[role as Exclude<Role, "UNKNOWN">] ?? "FILL";
}

// ---------------------------------------------------------------- ratings

/**
 * Turns a rank into a starting rating on the 1–10 scale, one step per tier
 * (Iron 1 … Challenger 10). The tier alone is enough: the rating is a whole number and
 * only a suggestion, which the user overrides the moment it looks wrong.
 *
 * Returns null for an unranked player — no rank means no opinion, so the rating stands.
 */
export function ratingFromTier(tier: RankTier | undefined): number | null {
  if (!tier || tier === "Unranked") return null;
  const index = tierIndex(tier);
  if (index <= 0) return null;
  return clampRating(index);
}

/** Rounds to a whole step and keeps the result on the scale. */
export function clampRating(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_RATING;
  return Math.min(MAX_RATING, Math.max(MIN_RATING, Math.round(value)));
}

/** The highest tier the scale can express, for labelling the slider ends. */
export const TOP_TIER: RankTier = TIER_ORDER[TIER_ORDER.length - 1];

// ---------------------------------------------------------------- riot ids

export interface RiotIdParts {
  gameName: string;
  tagLine: string;
}

/**
 * Reads a Riot ID the way it gets pasted: extra spaces, a missing tag, spaces inside
 * the name. Returns null when there is no name to search for.
 */
export function parseRiotId(input: string | undefined): RiotIdParts | null {
  const raw = (input ?? "").trim();
  if (!raw) return null;
  const hash = raw.indexOf("#");
  const gameName = (hash < 0 ? raw : raw.slice(0, hash)).trim();
  const tagLine = hash < 0 ? "" : raw.slice(hash + 1).trim();
  if (!gameName) return null;
  return { gameName, tagLine };
}

export function formatRiotId(parts: RiotIdParts): string {
  return parts.tagLine ? `${parts.gameName}#${parts.tagLine}` : parts.gameName;
}

// ---------------------------------------------------------------- invitations

/**
 * Whether the League client can address an invitation to this player.
 *
 * A Riot API puuid does not count: the client and the API use different id spaces, so
 * an id from one is meaningless to the other.
 */
export function canInvite(player: Pick<CustomPlayer, "summonerId" | "lcuPuuid">): boolean {
  return typeof player.summonerId === "number" || !!player.lcuPuuid;
}

export interface InvitePlan {
  invitations: CustomLobbyInvitation[];
  invitable: CustomPlayer[];
  /** Players the client cannot invite — shown before the click, not after. */
  missing: CustomPlayer[];
}

export function invitePlan(players: readonly CustomPlayer[]): InvitePlan {
  const invitable = players.filter(canInvite);
  return {
    invitable,
    missing: players.filter((p) => !canInvite(p)),
    invitations: invitable.map((p) => (typeof p.summonerId === "number" ? { toSummonerId: p.summonerId } : { toPuuid: p.lcuPuuid! })),
  };
}

// ---------------------------------------------------------------- announcement

const TEAM_LABEL: Record<number, string> = { 100: "BLUE", 200: "RED" };

/**
 * The team sheet posted in the lobby chat.
 *
 * It ends with an instruction rather than a flourish: the client exposes no way to move
 * another player between teams, so everyone has to place themselves.
 */
export function announcementText(split: BalancedSplit<CustomPlayer>): string {
  const header = `Summoner Vault — balanced teams (gap ${split.gap})`;
  const lines = split.teams.map((team) => {
    const roster = team.slots.map((slot) => `${roleLabel(slot.role)} ${slot.player.name}${slot.autofilled ? "*" : ""}`).join(" · ");
    return `${TEAM_LABEL[team.teamId] ?? team.teamId} ${team.total} — ${roster}`;
  });
  const footer = "Move yourself to your side — the client does not let anyone do it for you.";
  const text = [header, ...lines, footer].join("\n");
  return text.length <= MAX_CHAT_MESSAGE ? text : `${text.slice(0, MAX_CHAT_MESSAGE - 1)}…`;
}

// ---------------------------------------------------------------- announcing when it can land

/**
 * The client only opens the lobby's chat room once somebody else is in the lobby: an
 * announcement fired the instant the lobby is created has nowhere to go, however long it
 * waits. So it is armed at creation and posted when the first other player arrives.
 */
export const ANNOUNCE_WINDOW_MS = 15 * 60 * 1000;

export interface PendingAnnouncement {
  /** The team sheet to post, kept current while the announcement waits. */
  text: string;
  armedAt: number;
}

export type AnnounceDecision = "idle" | "wait" | "post" | "cancelled" | "expired";

/** Whether the lobby holds a human other than the local player — bots and spectators do not count. */
export function lobbyHasOtherPlayer(lobby: Pick<LcuLobby, "members" | "team100" | "team200" | "isCustom"> | null | undefined): boolean {
  if (!lobby) return false;
  return lobbyRoster(lobby).some((member) => !member.isLocal);
}

/**
 * What to do with an armed announcement, given the lobby as it stands.
 *
 * A missing lobby means "not there yet" right after creation, but "gone" once one has been
 * seen — the difference is the caller's to remember, which is why it is passed in.
 */
export function announceDecision(
  pending: PendingAnnouncement | null,
  lobby: Pick<LcuLobby, "members" | "team100" | "team200" | "isCustom"> | null | undefined,
  options: { now?: number; lobbyWasSeen?: boolean } = {},
): AnnounceDecision {
  if (!pending) return "idle";
  const now = options.now ?? Date.now();
  if (now - pending.armedAt > ANNOUNCE_WINDOW_MS) return "expired";
  if (!lobby) return options.lobbyWasSeen ? "cancelled" : "wait";
  return lobbyHasOtherPlayer(lobby) ? "post" : "wait";
}

// ---------------------------------------------------------------- importing a lobby

export interface LobbyImport {
  /** New players, ready to append to the roster. */
  toAdd: CustomPlayer[];
  /** Lobby members the roster already held. */
  alreadyPresent: number;
  /** Members left out because the roster is full. */
  noRoom: number;
}

/** A custom lobby lists its members twice — in `members` and in the two team buckets. */
function lobbyRoster(lobby: Pick<LcuLobby, "members" | "team100" | "team200" | "isCustom">): LcuLobbyMember[] {
  const pool = lobby.isCustom && (lobby.team100.length || lobby.team200.length) ? [...lobby.team100, ...lobby.team200] : lobby.members;
  const seen = new Set<string>();
  const out: LcuLobbyMember[] = [];
  for (const member of pool) {
    if (member.isBot || member.isSpectator) continue;
    const key = member.puuid || (member.summonerId ? `id:${member.summonerId}` : "") || `name:${nameKey(member.name)}`;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(member);
  }
  return out;
}

function nameKey(value: string | undefined): string {
  return (value || "").trim().toLowerCase();
}

/**
 * Whether the roster already holds this lobby member.
 *
 * A summoner id of 0 means the client had none to give, so it is never an identity —
 * matching two of them would merge unrelated players.
 */
function alreadyInRoster(existing: readonly CustomPlayer[], member: LcuLobbyMember): boolean {
  return existing.some(
    (p) =>
      (!!member.puuid && p.lcuPuuid === member.puuid) ||
      (!!member.summonerId && p.summonerId === member.summonerId) ||
      (!!nameKey(member.name) && nameKey(p.riotId) === nameKey(member.name)),
  );
}

/** The player's own position preferences, as the app names roles. Unknown ones are dropped. */
function rolesFromPositions(positions: readonly string[]): Role[] {
  const out: Role[] = [];
  for (const position of positions) {
    const role = normalizeRole(position);
    if (role !== "UNKNOWN" && !out.includes(role)) out.push(role);
  }
  return out;
}

function defaultImportId(index: number): string {
  return `cp_${Date.now().toString(36)}_${index}_${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Turns the people standing in the League lobby into roster entries.
 *
 * Adds only: players the roster already knows are left exactly as they are, so ratings
 * tuned over previous evenings survive an import. The rating starts at the default and is
 * marked as coming from the rank, which lets the lookup that follows set it properly.
 */
export function importablePlayers(
  lobby: Pick<LcuLobby, "members" | "team100" | "team200" | "isCustom"> | null,
  existing: readonly CustomPlayer[],
  makeId: (index: number) => string = defaultImportId,
): LobbyImport {
  if (!lobby) return { toAdd: [], alreadyPresent: 0, noRoom: 0 };

  let alreadyPresent = 0;
  const candidates: LcuLobbyMember[] = [];
  for (const member of lobbyRoster(lobby)) {
    if (alreadyInRoster(existing, member)) alreadyPresent++;
    else candidates.push(member);
  }

  const room = Math.max(0, ROSTER_SIZE - existing.length);
  const toAdd = candidates.slice(0, room).map((member, index) => {
    const parts = parseRiotId(member.name);
    return {
      id: makeId(index),
      // Lobby members arrive without a name at all — left blank so the lookup that
      // follows can fill it in from the puuid rather than find a placeholder in its way.
      name: parts?.gameName || member.name || "",
      riotId: member.name || undefined,
      rating: DEFAULT_RATING,
      // "rank" rather than "manual": the lookup that follows may set a better rating.
      ratingSource: "rank" as const,
      roles: rolesFromPositions(member.positions),
      lcuPuuid: member.puuid || undefined,
      summonerId: member.summonerId || undefined,
      summonerLevel: member.level || undefined,
      iconUrl: member.iconId ? getProfileIconUrl(member.iconId) : undefined,
    };
  });

  return { toAdd, alreadyPresent, noRoom: candidates.length - toAdd.length };
}
