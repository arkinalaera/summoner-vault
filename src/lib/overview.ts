import type { Account } from "@/types/account";
import { ladderScore } from "@/lib/rank";
import { weeklyLp, worstDecay } from "@/lib/account-sort";

export interface VaultOverview {
  total: number;
  topAccount: Account | null;
  rankedGames: number;
  /** games-weighted solo winrate, 0–100 */
  avgWinrate: number | null;
  /** sum of the 7-day LP deltas across accounts with history */
  weeklyLp: number | null;
  weeklyLpAccounts: number;
  decayAlerts: { account: Account; days: number }[];
  syncErrors: number;
}

export function vaultOverview(accounts: Account[], now = Date.now()): VaultOverview {
  let topAccount: Account | null = null;
  let rankedGames = 0;
  let wins = 0;
  let games = 0;
  let lpSum = 0;
  let lpAccounts = 0;
  const decayAlerts: { account: Account; days: number }[] = [];
  let syncErrors = 0;

  let topScore = -Infinity;

  for (const account of accounts) {
    // The leader's score is carried along instead of being recomputed for every candidate.
    const score = ladderScore(account.rankTier, account.rankDivision, account.leaguePoints);
    if (!topAccount || score > topScore) {
      topAccount = account;
      topScore = score;
    }
    rankedGames += (account.gamesCount ?? 0) + (account.flexGamesCount ?? 0);
    const soloGames = (account.wins ?? 0) + (account.losses ?? 0);
    wins += account.wins ?? 0;
    games += soloGames;
    const delta = weeklyLp(account, now);
    if (delta !== null) {
      lpSum += delta;
      lpAccounts++;
    }
    const decay = worstDecay(account);
    if (decay !== null && decay <= 7) decayAlerts.push({ account, days: decay });
    if (account.lastSyncError) syncErrors++;
  }

  if (topAccount && topAccount.rankTier === "Unranked") topAccount = accounts.length ? topAccount : null;

  return {
    total: accounts.length,
    topAccount,
    rankedGames,
    avgWinrate: games > 0 ? (wins / games) * 100 : null,
    weeklyLp: lpAccounts > 0 ? lpSum : null,
    weeklyLpAccounts: lpAccounts,
    decayAlerts: decayAlerts.sort((a, b) => a.days - b.days),
    syncErrors,
  };
}
