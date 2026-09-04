/**
 * Update check against the project's GitHub releases. The user publishes one release per
 * tag (named without a `v` prefix); the app only compares versions and offers the release
 * page — it never downloads anything itself.
 */

export const RELEASES_LATEST_URL = "https://api.github.com/repos/arkinalaera/summoner-vault/releases/latest";
export const RELEASES_PAGE_URL = "https://github.com/arkinalaera/summoner-vault/releases";
export const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

const CACHE_KEY = "sv_update_check_v1";

export interface ReleaseInfo {
  /** "2.4.0" — tag without its prefix */
  version: string;
  /** release page */
  url: string;
  name: string;
  publishedAt: string | null;
}

export interface UpdateCheck {
  latest: ReleaseInfo | null;
  updateAvailable: boolean;
  /** ms epoch of the answer (cached or fresh) */
  checkedAt: number;
  fromCache: boolean;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

interface CachedCheck {
  checkedAt: number;
  latest: ReleaseInfo | null;
}

// ---------------------------------------------------------------- versions

function parseVersion(value: string): { numbers: number[]; prerelease: boolean } {
  const trimmed = value.trim().replace(/^v/i, "");
  const [core, ...rest] = trimmed.split("-");
  const numbers = core.split(".").map((part) => {
    const n = parseInt(part, 10);
    return Number.isFinite(n) ? n : 0;
  });
  return { numbers, prerelease: rest.length > 0 };
}

/** -1, 0 or 1 like a comparator: numeric per segment, "v" prefix ignored, pre-releases below their release. */
export function compareVersions(a: string, b: string): number {
  const va = parseVersion(a);
  const vb = parseVersion(b);
  const length = Math.max(va.numbers.length, vb.numbers.length);
  for (let i = 0; i < length; i++) {
    const x = va.numbers[i] ?? 0;
    const y = vb.numbers[i] ?? 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  if (va.prerelease !== vb.prerelease) return va.prerelease ? -1 : 1;
  return 0;
}

// ---------------------------------------------------------------- releases

/** Reads a GitHub release payload; null for drafts, pre-releases or anything without a tag. */
export function parseRelease(json: unknown): ReleaseInfo | null {
  if (!json || typeof json !== "object") return null;
  const r = json as Record<string, unknown>;
  if (r.draft === true || r.prerelease === true) return null;
  const tag = typeof r.tag_name === "string" ? r.tag_name.trim() : "";
  if (!tag) return null;
  const version = tag.replace(/^v/i, "");
  return {
    version,
    url: typeof r.html_url === "string" && r.html_url ? r.html_url : RELEASES_PAGE_URL,
    name: typeof r.name === "string" && r.name ? r.name : version,
    publishedAt: typeof r.published_at === "string" ? r.published_at : null,
  };
}

// ---------------------------------------------------------------- check

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function readCache(storage: StorageLike | null): CachedCheck | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedCheck;
    if (!parsed || typeof parsed.checkedAt !== "number") return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(storage: StorageLike | null, value: CachedCheck): void {
  if (!storage) return;
  try {
    storage.setItem(CACHE_KEY, JSON.stringify(value));
  } catch {
    /* ignore: the check simply runs again next time */
  }
}

export interface CheckOptions {
  currentVersion: string;
  fetchImpl?: typeof fetch;
  /** null disables the cache; defaults to localStorage when available */
  storage?: StorageLike | null;
  now?: number;
  /** ignore the cached answer */
  force?: boolean;
}

/**
 * Latest release compared with the running version. Answers from the cache inside
 * UPDATE_CHECK_INTERVAL_MS; rejects on HTTP or network failure (nothing is cached then).
 */
export async function checkForUpdate(options: CheckOptions): Promise<UpdateCheck> {
  const now = options.now ?? Date.now();
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const isNewer = (latest: ReleaseInfo | null) => !!latest && compareVersions(latest.version, options.currentVersion) > 0;

  if (!options.force) {
    const cached = readCache(storage);
    if (cached && now - cached.checkedAt >= 0 && now - cached.checkedAt < UPDATE_CHECK_INTERVAL_MS) {
      return { latest: cached.latest, updateAvailable: isNewer(cached.latest), checkedAt: cached.checkedAt, fromCache: true };
    }
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl(RELEASES_LATEST_URL, { headers: { Accept: "application/vnd.github+json" } });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const latest = parseRelease(await response.json());
  writeCache(storage, { checkedAt: now, latest });
  return { latest, updateAvailable: isNewer(latest), checkedAt: now, fromCache: false };
}
