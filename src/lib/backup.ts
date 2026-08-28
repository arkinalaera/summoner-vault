import type { Account } from "@/types/account";

export const BACKUP_FORMAT = "summoner-vault-backup";
export const BACKUP_VERSION = 1;

export type BackupErrorCode = "invalid-format" | "passphrase-required" | "wrong-passphrase" | "unsupported-version";

export class BackupError extends Error {
  code: BackupErrorCode;
  constructor(code: BackupErrorCode, message: string) {
    super(message);
    this.name = "BackupError";
    this.code = code;
  }
}

interface EncryptedPayload {
  salt: string;
  iv: string;
  data: string;
  iterations: number;
}

export interface VaultBackup {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  encrypted: boolean;
  accountCount: number;
  accounts?: Account[];
  payload?: EncryptedPayload;
}

const PBKDF2_ITERATIONS = 210_000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function deriveKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Serializes the vault. With a passphrase the accounts are AES-GCM encrypted. */
export async function createBackup(accounts: Account[], passphrase?: string): Promise<string> {
  const base = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    accountCount: accounts.length,
  } as const;

  if (!passphrase) {
    const backup: VaultBackup = { ...base, encrypted: false, accounts };
    return JSON.stringify(backup, null, 2);
  }

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt, PBKDF2_ITERATIONS);
  const plaintext = new TextEncoder().encode(JSON.stringify(accounts));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, plaintext);

  const backup: VaultBackup = {
    ...base,
    encrypted: true,
    payload: {
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      data: bytesToBase64(new Uint8Array(ciphertext)),
      iterations: PBKDF2_ITERATIONS,
    },
  };
  return JSON.stringify(backup, null, 2);
}

/** Reads a backup file's envelope without decrypting it. */
export function inspectBackup(text: string): VaultBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new BackupError("invalid-format", "This file is not a Summoner Vault backup.");
  }
  const backup = parsed as Partial<VaultBackup>;
  if (!backup || backup.format !== BACKUP_FORMAT) {
    throw new BackupError("invalid-format", "This file is not a Summoner Vault backup.");
  }
  if (typeof backup.version !== "number" || backup.version > BACKUP_VERSION) {
    throw new BackupError("unsupported-version", "This backup was created by a newer version of Summoner Vault.");
  }
  return backup as VaultBackup;
}

function isAccountLike(value: unknown): value is Account {
  if (!value || typeof value !== "object") return false;
  const acc = value as Record<string, unknown>;
  return typeof acc.id === "string" && typeof acc.summonerName === "string" && typeof acc.region === "string";
}

/** Returns the accounts contained in a backup, decrypting when needed. */
export async function readBackup(text: string, passphrase?: string): Promise<Account[]> {
  const backup = inspectBackup(text);

  let accounts: unknown;
  if (!backup.encrypted) {
    accounts = backup.accounts;
  } else {
    if (!passphrase) {
      throw new BackupError("passphrase-required", "This backup is encrypted. Enter its passphrase to import it.");
    }
    const payload = backup.payload;
    if (!payload?.salt || !payload?.iv || !payload?.data) {
      throw new BackupError("invalid-format", "The encrypted payload is missing or damaged.");
    }
    try {
      const key = await deriveKey(passphrase, base64ToBytes(payload.salt), payload.iterations || PBKDF2_ITERATIONS);
      const plaintext = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: base64ToBytes(payload.iv) as BufferSource },
        key,
        base64ToBytes(payload.data) as BufferSource,
      );
      accounts = JSON.parse(new TextDecoder().decode(plaintext));
    } catch {
      throw new BackupError("wrong-passphrase", "Wrong passphrase. The backup could not be decrypted.");
    }
  }

  if (!Array.isArray(accounts) || !accounts.every(isAccountLike)) {
    throw new BackupError("invalid-format", "The backup does not contain a valid account list.");
  }
  return accounts;
}

export interface MergeResult {
  merged: Account[];
  added: number;
  skipped: number;
}

/** Adds imported accounts that are not already in the vault (same id or same Riot ID + region). */
export function mergeAccounts(existing: Account[], imported: Account[]): MergeResult {
  const ids = new Set(existing.map((a) => a.id));
  const riotIds = new Set(existing.map((a) => `${a.region}:${a.summonerName.toLowerCase()}`));
  const merged = [...existing];
  let added = 0;
  let skipped = 0;
  for (const account of imported) {
    const riotKey = `${account.region}:${account.summonerName.toLowerCase()}`;
    if (ids.has(account.id) || riotIds.has(riotKey)) {
      skipped++;
      continue;
    }
    merged.push(account);
    ids.add(account.id);
    riotIds.add(riotKey);
    added++;
  }
  return { merged, added, skipped };
}
