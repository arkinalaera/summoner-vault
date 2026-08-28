/**
 * Migration script to encrypt existing unencrypted accounts stored in localStorage.
 * Runs once; newer installs keep accounts in an encrypted file managed by Electron.
 */

const STORAGE_KEY = "lol_accounts";
const MIGRATION_FLAG = "lol_accounts_encrypted";

type StoredAccount = Record<string, unknown> & { login?: unknown; password?: unknown };

export async function migrateToEncryptedStorage(): Promise<void> {
  if (localStorage.getItem(MIGRATION_FLAG) === "true") {
    return;
  }

  const api = typeof window !== "undefined" ? window.api : undefined;
  if (!api?.encryptAccount) {
    console.warn("Encryption API not available, skipping migration");
    return;
  }

  try {
    const data = localStorage.getItem(STORAGE_KEY);
    if (!data) {
      localStorage.setItem(MIGRATION_FLAG, "true");
      return;
    }

    const accounts = JSON.parse(data) as StoredAccount[];
    console.log(`Migrating ${accounts.length} accounts to encrypted storage...`);

    const encryptedAccounts = await Promise.all(
      accounts.map(async (acc) => {
        const isEncrypted =
          typeof acc.login === "string" && acc.login.includes(":") && typeof acc.password === "string" && acc.password.includes(":");
        if (isEncrypted) {
          return acc;
        }
        return api.encryptAccount(acc);
      }),
    );

    localStorage.setItem(STORAGE_KEY, JSON.stringify(encryptedAccounts));
    localStorage.setItem(MIGRATION_FLAG, "true");
    console.log("Migration to encrypted storage completed successfully");
  } catch (error) {
    console.error("Failed to migrate accounts to encrypted storage:", error);
    throw error;
  }
}
