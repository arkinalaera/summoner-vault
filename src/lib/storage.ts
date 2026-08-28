import type { Account } from "@/types/account";

const STORAGE_KEY = "lol_accounts";
const MIGRATION_FLAG = "lol_accounts_migrated_to_file";

// In-memory cache for decrypted accounts
let accountsCache: Account[] | null = null;
let cacheTimestamp = 0;
const CACHE_DURATION = 10 * 60 * 1000; // 10 minutes cache

function invalidateCache() {
  accountsCache = null;
  cacheTimestamp = 0;
}

function isCacheValid(): boolean {
  return accountsCache !== null && Date.now() - cacheTimestamp < CACHE_DURATION;
}

function desktopApi(): LeagueDesktopApi | undefined {
  return typeof window !== "undefined" ? window.api : undefined;
}

function hasElectronApi(): boolean {
  const api = desktopApi();
  return !!(api?.getAccounts && api?.saveAccounts);
}

/**
 * Migrate accounts from localStorage to file-based storage (one-time)
 */
async function migrateFromLocalStorage(): Promise<void> {
  const api = desktopApi();

  if (localStorage.getItem(MIGRATION_FLAG) || !api?.migrateAccountsFromLocalStorage) {
    return;
  }

  try {
    const localData = localStorage.getItem(STORAGE_KEY);
    if (localData) {
      const localAccounts = JSON.parse(localData) as Account[];
      if (localAccounts.length > 0) {
        const result = await api.migrateAccountsFromLocalStorage(localAccounts);
        if (result.migrated) {
          console.log(`Migrated ${result.count} accounts from localStorage to file storage`);
          localStorage.removeItem(STORAGE_KEY);
        }
      }
    }
    localStorage.setItem(MIGRATION_FLAG, "true");
  } catch (error) {
    console.error("Failed to migrate accounts from localStorage:", error);
  }
}

export const storage = {
  getAccounts: async (): Promise<Account[]> => {
    await migrateFromLocalStorage();

    if (isCacheValid() && accountsCache) {
      return [...accountsCache];
    }

    try {
      const api = desktopApi();

      if (api && hasElectronApi()) {
        const accounts = (await api.getAccounts()) as Account[];
        accountsCache = accounts;
        cacheTimestamp = Date.now();
        return accounts;
      }

      // Fallback to localStorage (development without Electron)
      const data = localStorage.getItem(STORAGE_KEY);
      const accounts = data ? (JSON.parse(data) as Account[]) : [];
      accountsCache = accounts;
      cacheTimestamp = Date.now();
      return accounts;
    } catch (error) {
      console.error("Error reading accounts:", error);
      return [];
    }
  },

  saveAccounts: async (accounts: Account[]): Promise<void> => {
    try {
      const api = desktopApi();

      if (api && hasElectronApi()) {
        await api.saveAccounts(accounts);
        invalidateCache();
        return;
      }

      localStorage.setItem(STORAGE_KEY, JSON.stringify(accounts));
      invalidateCache();
    } catch (error) {
      console.error("Error saving accounts:", error);
    }
  },

  addAccount: async (account: Account): Promise<void> => {
    const api = desktopApi();

    if (api && hasElectronApi()) {
      await api.addAccount(account);
      invalidateCache();
      return;
    }

    const accounts = await storage.getAccounts();
    accounts.push(account);
    await storage.saveAccounts(accounts);
  },

  updateAccount: async (updatedAccount: Account): Promise<void> => {
    const api = desktopApi();

    if (api && hasElectronApi()) {
      await api.updateAccount(updatedAccount);
      invalidateCache();
      return;
    }

    const accounts = await storage.getAccounts();
    const index = accounts.findIndex((a) => a.id === updatedAccount.id);
    if (index !== -1) {
      accounts[index] = updatedAccount;
      await storage.saveAccounts(accounts);
    }
  },

  deleteAccount: async (id: string): Promise<void> => {
    const api = desktopApi();

    if (api && hasElectronApi()) {
      await api.deleteAccount(id);
      invalidateCache();
      return;
    }

    const accounts = await storage.getAccounts();
    const filtered = accounts.filter((a) => a.id !== id);
    await storage.saveAccounts(filtered);
  },
};
