/**
 * Renderer-side shapes of the client automations (auto pick & ban lists, queue autopilot),
 * kept free of React so they can be unit-tested. The main process normalises the same
 * shapes in electron/services/champion-select-logic.cjs and electron/services/autopilot.cjs.
 */

export const PICK_KEYS: ChampionPickKey[] = ["DEFAULT", "TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"];
export const PICK_KEY_LABEL: Record<ChampionPickKey, string> = { DEFAULT: "Default", TOP: "Top", JUNGLE: "Jungle", MIDDLE: "Mid", BOTTOM: "Bot", UTILITY: "Support" };
const MAX_LIST = 10;

/** Ordered champion lists per assigned role plus the ban list; the two single ids mirror DEFAULT[0] and bans[0]. */
export interface AutoPickBanSettings {
  enabled: boolean;
  picks: Record<ChampionPickKey, number[]>;
  bans: number[];
  pickChampionId: number | null;
  banChampionId: number | null;
}

export interface AutoPickBanPatch {
  enabled?: boolean;
  /** the sidebar's quick pick: edits DEFAULT[0], null removes it */
  pickChampionId?: number | null;
  /** the sidebar's quick ban: edits bans[0], null removes it */
  banChampionId?: number | null;
  picks?: Partial<Record<ChampionPickKey, number[]>>;
  bans?: number[];
}

function emptyPicks(): Record<ChampionPickKey, number[]> {
  return { DEFAULT: [], TOP: [], JUNGLE: [], MIDDLE: [], BOTTOM: [], UTILITY: [] };
}

/** Positive, de-duplicated champion ids, at most ten. */
export function idList(value: unknown): number[] {
  const out: number[] = [];
  for (const item of Array.isArray(value) ? value : []) {
    const id = Number(item);
    if (Number.isInteger(id) && id > 0 && !out.includes(id)) out.push(id);
  }
  return out.slice(0, MAX_LIST);
}

/** Same normalisation as the main process: lists win, the first version's single ids are migrated. */
export function normalizePickBan(raw: Partial<ChampionSelectSettings> | null | undefined): AutoPickBanSettings {
  const input = raw ?? {};
  const picks = emptyPicks();
  let bans: number[] = [];
  if ((input.picks && typeof input.picks === "object") || Array.isArray(input.bans)) {
    for (const key of PICK_KEYS) picks[key] = idList(input.picks?.[key]);
    bans = idList(input.bans);
  } else {
    if (input.pickChampionId) picks.DEFAULT = [input.pickChampionId];
    if (input.banChampionId) bans = [input.banChampionId];
  }
  return { enabled: !!input.enabled, picks, bans, pickChampionId: picks.DEFAULT[0] ?? null, banChampionId: bans[0] ?? null };
}

/** The quick pickers edit the first slot of a list; the fallbacks behind it stay. */
export function replaceFirst(list: number[], id: number | null): number[] {
  const rest = list.slice(1).filter((x) => x !== id);
  return id === null ? rest : [id, ...rest].slice(0, MAX_LIST);
}

/** Applies a patch (quick pick / ban, per-role lists, ban list, switch) and re-normalises. */
export function applyPickBanPatch(current: AutoPickBanSettings, patch: AutoPickBanPatch): AutoPickBanSettings {
  const picks = { ...current.picks };
  if (patch.picks) {
    for (const key of PICK_KEYS) {
      const list = patch.picks[key];
      if (list) picks[key] = idList(list);
    }
  }
  if (patch.pickChampionId !== undefined) picks.DEFAULT = replaceFirst(picks.DEFAULT, patch.pickChampionId);
  let bans = patch.bans ? idList(patch.bans) : current.bans;
  if (patch.banChampionId !== undefined) bans = replaceFirst(bans, patch.banChampionId);
  return normalizePickBan({ enabled: patch.enabled ?? current.enabled, picks, bans });
}

// ---------------------------------------------------------------- autopilot

export const POSITION_LABEL: Record<LobbyPosition, string> = { TOP: "Top", JUNGLE: "Jungle", MIDDLE: "Mid", BOTTOM: "Bot", UTILITY: "Support", FILL: "Fill", UNSELECTED: "None" };
export const PRIMARY_POSITIONS: LobbyPosition[] = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY", "FILL"];
export const SECONDARY_POSITIONS: LobbyPosition[] = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY", "FILL", "UNSELECTED"];

export const DEFAULT_AUTOPILOT: AutopilotSettings = { queueAfterLogin: false, queueId: 420, primary: "FILL", secondary: "UNSELECTED", keepPlaying: false, games: 1, requeueDelayMs: 15000 };
export const IDLE_AUTOPILOT: AutopilotStatus = { active: false, stage: "idle", gamesPlayed: 0, gamesTarget: 0, queueId: null, message: "", nextActionAt: null, updatedAt: 0 };

/** The queues offered when the client cannot be asked (closed): same ids and order as electron/lcu/queue.cjs. */
export const FALLBACK_QUEUES: AutopilotQueue[] = [
  { queueId: 420, label: "Ranked Solo/Duo", available: true, needsPositions: true },
  { queueId: 440, label: "Ranked Flex", available: true, needsPositions: true },
  { queueId: 400, label: "Normal (Draft)", available: true, needsPositions: true },
  { queueId: 480, label: "Swiftplay", available: true, needsPositions: false },
  { queueId: 430, label: "Normal (Blind)", available: true, needsPositions: false },
  { queueId: 450, label: "ARAM", available: true, needsPositions: false },
];

/** "Autopilot · Ranked Solo/Duo · game 1 of 3 · playing again in 12 s" */
export function describeAutopilot(status: AutopilotStatus, queueLabel: string, now: number = Date.now()): string {
  const parts = ["Autopilot"];
  if (queueLabel) parts.push(queueLabel);
  if (status.gamesTarget > 0) {
    const current = status.stage === "done" || status.stage === "post-game" || status.stage === "requeue" ? status.gamesPlayed : Math.min(status.gamesTarget, status.gamesPlayed + 1);
    parts.push(`game ${current} of ${status.gamesTarget}`);
  }
  if (status.nextActionAt) parts.push(`playing again in ${Math.max(0, Math.ceil((status.nextActionAt - now) / 1000))} s`);
  else if (status.message) parts.push(status.message.replace(/\.$/, ""));
  return parts.join(" · ");
}
