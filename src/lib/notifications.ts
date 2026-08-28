import type { Account } from "@/types/account";
import { getDecayInfo } from "@/lib/decay";

const PREF_KEY = "sv_notify_decay";
const STAMP_KEY = "sv_decay_notified";
export const DECAY_ALERT_DAYS = 3;

export function decayNotificationsEnabled(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) === "true";
  } catch {
    return false;
  }
}

export function setDecayNotificationsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(PREF_KEY, enabled ? "true" : "false");
  } catch {
    /* ignore */
  }
}

export function canNotify(): boolean {
  return typeof Notification !== "undefined";
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (!canNotify()) return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  try {
    const result = await Notification.requestPermission();
    return result === "granted";
  } catch {
    return false;
  }
}

export function notify(title: string, body: string, tag?: string): void {
  if (!canNotify() || Notification.permission !== "granted") return;
  try {
    new Notification(title, { body, tag, silent: false });
  } catch (error) {
    console.warn("[notifications] Failed to show notification:", error);
  }
}

/** Accounts whose (estimated) solo or flex decay is at or below `days`. */
export function accountsAtDecayRisk(accounts: Account[], days = DECAY_ALERT_DAYS): { account: Account; days: number }[] {
  const out: { account: Account; days: number }[] = [];
  for (const account of accounts) {
    const solo = getDecayInfo(account.soloDecayDays, account.decayLastUpdated).days;
    const flex = getDecayInfo(account.flexDecayDays, account.decayLastUpdated).days;
    const candidates = [solo, flex].filter((d): d is number => d !== undefined && d >= 0);
    if (candidates.length === 0) continue;
    const min = Math.min(...candidates);
    if (min <= days) out.push({ account, days: min });
  }
  return out.sort((a, b) => a.days - b.days);
}

/**
 * Sends at most one OS notification per account per day for accounts about to decay.
 * Returns the number of notifications sent.
 */
export function notifyDecayWarnings(accounts: Account[]): number {
  if (!decayNotificationsEnabled() || !canNotify() || Notification.permission !== "granted") return 0;
  let stamps: Record<string, string> = {};
  try {
    stamps = JSON.parse(localStorage.getItem(STAMP_KEY) || "{}");
  } catch {
    stamps = {};
  }
  const today = new Date().toISOString().slice(0, 10);
  let sent = 0;
  for (const { account, days } of accountsAtDecayRisk(accounts)) {
    if (stamps[account.id] === today) continue;
    notify(
      `${account.summonerName} decays in ${days} day${days === 1 ? "" : "s"}`,
      days === 0 ? "Play a ranked game today to keep the rank." : "Play a ranked game before the next 2 AM reset.",
      `decay-${account.id}`,
    );
    stamps[account.id] = today;
    sent++;
  }
  try {
    localStorage.setItem(STAMP_KEY, JSON.stringify(stamps));
  } catch {
    /* ignore */
  }
  return sent;
}
