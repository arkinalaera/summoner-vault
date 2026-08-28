import type { RankDivision, RankTier } from "@/types/account";

const BASE_RANK_EMBLEM_URL =
  "https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-shared-components/global/default/images";

export const rankEmblemUrl: Record<RankTier, string> = {
  Unranked: `${BASE_RANK_EMBLEM_URL}/unranked.png`,
  Iron: `${BASE_RANK_EMBLEM_URL}/iron.png`,
  Bronze: `${BASE_RANK_EMBLEM_URL}/bronze.png`,
  Silver: `${BASE_RANK_EMBLEM_URL}/silver.png`,
  Gold: `${BASE_RANK_EMBLEM_URL}/gold.png`,
  Platinum: `${BASE_RANK_EMBLEM_URL}/platinum.png`,
  Emerald: `${BASE_RANK_EMBLEM_URL}/emerald.png`,
  Diamond: `${BASE_RANK_EMBLEM_URL}/diamond.png`,
  Master: `${BASE_RANK_EMBLEM_URL}/master.png`,
  Grandmaster: `${BASE_RANK_EMBLEM_URL}/grandmaster.png`,
  Challenger: `${BASE_RANK_EMBLEM_URL}/challenger.png`,
};

/** Tiers from lowest to highest. Unranked sorts below everything. */
export const TIER_ORDER: RankTier[] = [
  "Unranked",
  "Iron",
  "Bronze",
  "Silver",
  "Gold",
  "Platinum",
  "Emerald",
  "Diamond",
  "Master",
  "Grandmaster",
  "Challenger",
];

/** Divisions from lowest to highest. */
export const DIVISION_ORDER: RankDivision[] = ["IV", "III", "II", "I"];

export const APEX_TIERS: ReadonlySet<RankTier> = new Set(["Master", "Grandmaster", "Challenger"]);

export function isApexTier(tier: RankTier | undefined): boolean {
  return !!tier && APEX_TIERS.has(tier);
}

/** Position of a tier in the ladder (Unranked = 0, Iron = 1 … Challenger = 10). */
export function tierIndex(tier: RankTier | undefined): number {
  const idx = TIER_ORDER.indexOf(tier ?? "Unranked");
  return idx < 0 ? 0 : idx;
}

function divisionIndex(division: RankDivision | undefined): number {
  const idx = DIVISION_ORDER.indexOf(division ?? "IV");
  return idx < 0 ? 0 : idx;
}

/**
 * Absolute LP value on a single continuous scale, suited to charts and deltas:
 * Iron IV 0 LP = 0, each division spans 100 LP, each tier 400 LP,
 * apex tiers share the same base (Master 0 LP = 2800) so LP gains stay linear.
 * Unranked = -1.
 */
export function lpValue(tier: RankTier | undefined, division?: RankDivision, lp = 0): number {
  if (!tier || tier === "Unranked") return -1;
  if (isApexTier(tier)) {
    return 7 * 400 + Math.max(0, lp);
  }
  return (tierIndex(tier) - 1) * 400 + divisionIndex(division) * 100 + Math.max(0, lp);
}

/**
 * Sort key that always ranks Challenger > Grandmaster > Master, regardless of LP,
 * and otherwise follows the ladder. Unranked is last.
 */
export function ladderScore(tier: RankTier | undefined, division?: RankDivision, lp = 0): number {
  if (!tier || tier === "Unranked") return -1;
  return tierIndex(tier) * 100_000 + (isApexTier(tier) ? 0 : divisionIndex(division) * 10_000) + Math.max(0, lp);
}

/** "Emerald II · 54 LP", "Master · 312 LP", "Unranked" */
export function formatRank(tier: RankTier | undefined, division?: RankDivision, lp?: number): string {
  if (!tier || tier === "Unranked") return "Unranked";
  const label = isApexTier(tier) || !division ? tier : `${tier} ${division}`;
  return `${label} · ${lp ?? 0} LP`;
}

/** "E2", "M", "U" — for very compact contexts. */
export function shortRank(tier: RankTier | undefined, division?: RankDivision): string {
  if (!tier || tier === "Unranked") return "—";
  const letter = tier === "Grandmaster" ? "GM" : tier[0];
  if (isApexTier(tier) || !division) return letter;
  const num = DIVISION_ORDER.indexOf(division);
  return `${letter}${num < 0 ? "" : 4 - num}`;
}

export type TierToken =
  | "unranked"
  | "iron"
  | "bronze"
  | "silver"
  | "gold"
  | "platinum"
  | "emerald"
  | "diamond"
  | "master"
  | "grandmaster"
  | "challenger";

export function tierToken(tier: RankTier | undefined): TierToken {
  return ((tier ?? "Unranked").toLowerCase() as TierToken) || "unranked";
}

/** Winrate 0–100 or null when there are no games. */
export function winrate(wins?: number, losses?: number): number | null {
  const w = wins ?? 0;
  const l = losses ?? 0;
  if (w + l === 0) return null;
  return (w / (w + l)) * 100;
}

/** Human label for an absolute LP value (see lpValue): 1250 → "Gold IV", 3100 → "Master+ 300". */
export function describeLpValue(value: number): string {
  if (value < 0) return "Unranked";
  if (value >= 7 * 400) return `Master+ ${Math.round(value - 7 * 400)}`;
  const tier = TIER_ORDER[Math.min(7, Math.floor(value / 400) + 1)];
  const division = DIVISION_ORDER[Math.min(3, Math.floor((value % 400) / 100))];
  return `${tier} ${division}`;
}
