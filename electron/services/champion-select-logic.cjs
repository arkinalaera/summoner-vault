/**
 * Decisions of the auto pick & ban, kept pure so they are unit-tested without a client:
 * which champion to pick for the assigned role (with fallbacks), which one to ban without
 * banning what an ally declared, and the shape of the settings (with the migration of the
 * first version's single pick and ban).
 */

const ROLES = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"];
/** `DEFAULT` serves blind pick, ARAM, custom games and any role without its own list. */
const PICK_KEYS = ["DEFAULT", ...ROLES];
const MAX_LIST = 10;

function idList(value) {
  const out = [];
  for (const item of Array.isArray(value) ? value : []) {
    const id = Number(item);
    if (!Number.isInteger(id) || id <= 0 || out.includes(id)) continue;
    out.push(id);
    if (out.length >= MAX_LIST) break;
  }
  return out;
}

function positiveId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * Settings in their current shape, whatever was stored: lists per role and bans, or the
 * first version's `pickChampionId` / `banChampionId`. Lists win when both are present.
 */
function normalizeSettings(raw) {
  const input = raw && typeof raw === "object" ? raw : {};
  const picks = {};
  for (const key of PICK_KEYS) picks[key] = [];
  const hasLists = (input.picks && typeof input.picks === "object") || Array.isArray(input.bans);
  if (hasLists) {
    const source = input.picks && typeof input.picks === "object" ? input.picks : {};
    for (const key of PICK_KEYS) picks[key] = idList(source[key]);
    return { enabled: !!input.enabled, picks, bans: idList(input.bans) };
  }
  const pick = positiveId(input.pickChampionId);
  const ban = positiveId(input.banChampionId);
  picks.DEFAULT = pick ? [pick] : [];
  return { enabled: !!input.enabled, picks, bans: ban ? [ban] : [] };
}

/** The first version's fields, for the sidebar's quick pickers and older callers. */
function legacyFields(settings) {
  const s = normalizeSettings(settings);
  return { pickChampionId: s.picks.DEFAULT[0] ?? null, banChampionId: s.bans[0] ?? null };
}

// ---------------------------------------------------------------- session reading

function localCell(session) {
  if (!session || typeof session !== "object") return null;
  const team = Array.isArray(session.myTeam) ? session.myTeam : [];
  return team.find((cell) => cell && cell.cellId === session.localPlayerCellId) || null;
}

/** "MIDDLE", "TOP"… as assigned by the client, "" when the queue has no roles. */
function positionOf(session) {
  const cell = localCell(session);
  return cell ? String(cell.assignedPosition || "").toUpperCase() : "";
}

function candidatesFor(settings, position) {
  const s = normalizeSettings(settings);
  const own = position && Array.isArray(s.picks[position]) ? s.picks[position] : [];
  return own.length > 0 ? own : s.picks.DEFAULT;
}

function bannedIds(session) {
  const bans = session && typeof session === "object" && session.bans && typeof session.bans === "object" ? session.bans : {};
  const all = [...(Array.isArray(bans.myTeamBans) ? bans.myTeamBans : []), ...(Array.isArray(bans.theirTeamBans) ? bans.theirTeamBans : [])];
  return new Set(all.map(Number).filter((id) => id > 0));
}

/** Champions the allies already hold — their locked picks, and their declared intents when asked. */
function allyChampions(session, { intents }) {
  const out = new Set();
  if (!session || typeof session !== "object") return out;
  for (const cell of Array.isArray(session.myTeam) ? session.myTeam : []) {
    if (!cell || cell.cellId === session.localPlayerCellId) continue;
    const picked = Number(cell.championId);
    if (picked > 0) out.add(picked);
    const intent = Number(cell.championPickIntent);
    if (intents && intent > 0) out.add(intent);
  }
  return out;
}

// ---------------------------------------------------------------- decisions

/**
 * The champion to pick: first of the role's list (else the default list) that is neither
 * banned nor taken by an ally, and that the client lists as pickable when that list is known.
 */
function choosePick({ session, settings, pickable }) {
  const candidates = candidatesFor(settings, positionOf(session));
  const banned = bannedIds(session);
  const taken = allyChampions(session, { intents: false });
  const allowed = Array.isArray(pickable) ? new Set(pickable.map(Number)) : null;
  for (const id of candidates) {
    if (banned.has(id) || taken.has(id)) continue;
    if (allowed && !allowed.has(id)) continue;
    return id;
  }
  return null;
}

/**
 * The champion to ban: first of the ban list that is not banned yet and that no ally
 * declared or locked — banning a teammate's champion is the classic mistake.
 */
function chooseBan({ session, settings, bannable }) {
  const s = normalizeSettings(settings);
  const banned = bannedIds(session);
  const allies = allyChampions(session, { intents: true });
  const allowed = Array.isArray(bannable) ? new Set(bannable.map(Number)) : null;
  for (const id of s.bans) {
    if (banned.has(id) || allies.has(id)) continue;
    if (allowed && !allowed.has(id)) continue;
    return id;
  }
  return null;
}

module.exports = { PICK_KEYS, ROLES, candidatesFor, chooseBan, choosePick, legacyFields, normalizeSettings, positionOf };
