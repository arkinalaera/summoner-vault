import { describe, expect, it } from "vitest";
import { checkForUpdate, compareVersions, parseRelease, RELEASES_LATEST_URL, UPDATE_CHECK_INTERVAL_MS } from "./updates";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
  };
}

function release(overrides: Record<string, unknown> = {}) {
  return {
    tag_name: "2.4.0",
    html_url: "https://github.com/arkinalaera/summoner-vault/releases/tag/2.4.0",
    name: "2.4.0",
    published_at: "2026-09-10T10:00:00Z",
    draft: false,
    prerelease: false,
    ...overrides,
  };
}

function fakeFetch(status: number, body: unknown) {
  const calls: string[] = [];
  const fn = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
  }) as typeof fetch;
  return { fn, calls };
}

describe("compareVersions", () => {
  it("compares numerically, segment by segment", () => {
    expect(compareVersions("2.4.0", "2.3.1")).toBe(1);
    expect(compareVersions("2.10.0", "2.9.1")).toBe(1);
    expect(compareVersions("2.3.1", "2.4.0")).toBe(-1);
  });

  it("ignores a v prefix and missing segments", () => {
    expect(compareVersions("v2.3.1", "2.3.1")).toBe(0);
    expect(compareVersions("2.3", "2.3.0")).toBe(0);
  });

  it("ranks a pre-release below the release", () => {
    expect(compareVersions("2.4.0-beta.1", "2.4.0")).toBe(-1);
  });
});

describe("parseRelease", () => {
  it("reads the version, page and date", () => {
    const info = parseRelease(release({ tag_name: "v2.4.0" }));
    expect(info).toEqual({ version: "2.4.0", url: "https://github.com/arkinalaera/summoner-vault/releases/tag/2.4.0", name: "2.4.0", publishedAt: "2026-09-10T10:00:00Z" });
  });

  it("ignores drafts, pre-releases and payloads without a tag", () => {
    expect(parseRelease(release({ draft: true }))).toBeNull();
    expect(parseRelease(release({ prerelease: true }))).toBeNull();
    expect(parseRelease({ html_url: "x" })).toBeNull();
    expect(parseRelease(null)).toBeNull();
  });
});

describe("checkForUpdate", () => {
  it("reports a newer release and remembers the answer", async () => {
    const storage = memoryStorage();
    const fetch = fakeFetch(200, release());
    const result = await checkForUpdate({ currentVersion: "2.3.1", fetchImpl: fetch.fn, storage, now: 1000 });
    expect(result.updateAvailable).toBe(true);
    expect(result.latest?.version).toBe("2.4.0");
    expect(result.fromCache).toBe(false);
    expect(result.checkedAt).toBe(1000);
    expect(fetch.calls).toEqual([RELEASES_LATEST_URL]);
  });

  it("serves the cached answer inside the interval and asks again after it", async () => {
    const storage = memoryStorage();
    const fetch = fakeFetch(200, release());
    await checkForUpdate({ currentVersion: "2.3.1", fetchImpl: fetch.fn, storage, now: 1000 });
    const cached = await checkForUpdate({ currentVersion: "2.3.1", fetchImpl: fetch.fn, storage, now: 2000 });
    expect(cached.fromCache).toBe(true);
    expect(cached.updateAvailable).toBe(true);
    expect(fetch.calls).toHaveLength(1);
    await checkForUpdate({ currentVersion: "2.3.1", fetchImpl: fetch.fn, storage, now: 1000 + UPDATE_CHECK_INTERVAL_MS + 1 });
    expect(fetch.calls).toHaveLength(2);
  });

  it("asks again when forced", async () => {
    const storage = memoryStorage();
    const fetch = fakeFetch(200, release());
    await checkForUpdate({ currentVersion: "2.3.1", fetchImpl: fetch.fn, storage, now: 1000 });
    await checkForUpdate({ currentVersion: "2.3.1", fetchImpl: fetch.fn, storage, now: 2000, force: true });
    expect(fetch.calls).toHaveLength(2);
  });

  it("is up to date when the current version matches or is ahead of the release", async () => {
    const same = await checkForUpdate({ currentVersion: "2.4.0", fetchImpl: fakeFetch(200, release()).fn, storage: memoryStorage(), now: 1000 });
    expect(same.updateAvailable).toBe(false);
    const dev = await checkForUpdate({ currentVersion: "2.5.0", fetchImpl: fakeFetch(200, release()).fn, storage: memoryStorage(), now: 1000 });
    expect(dev.updateAvailable).toBe(false);
    expect(dev.latest?.version).toBe("2.4.0");
  });

  it("re-evaluates a cached release against the running version", async () => {
    const storage = memoryStorage();
    await checkForUpdate({ currentVersion: "2.3.1", fetchImpl: fakeFetch(200, release()).fn, storage, now: 1000 });
    // The app was updated in between: the cached 2.4.0 is no longer newer
    const after = await checkForUpdate({ currentVersion: "2.4.0", fetchImpl: fakeFetch(200, release()).fn, storage, now: 2000 });
    expect(after.fromCache).toBe(true);
    expect(after.updateAvailable).toBe(false);
  });

  it("rejects on an HTTP error or a network failure without caching", async () => {
    const storage = memoryStorage();
    await expect(checkForUpdate({ currentVersion: "2.3.1", fetchImpl: fakeFetch(403, {}).fn, storage, now: 1000 })).rejects.toThrow(/403/);
    const failing = (async () => {
      throw new Error("offline");
    }) as unknown as typeof globalThis.fetch;
    await expect(checkForUpdate({ currentVersion: "2.3.1", fetchImpl: failing, storage, now: 1000 })).rejects.toThrow(/offline/);
    const later = fakeFetch(200, release());
    const result = await checkForUpdate({ currentVersion: "2.3.1", fetchImpl: later.fn, storage, now: 1500 });
    expect(result.fromCache).toBe(false);
  });

  it("works without any storage", async () => {
    const result = await checkForUpdate({ currentVersion: "2.3.1", fetchImpl: fakeFetch(200, release()).fn, storage: null, now: 1000 });
    expect(result.updateAvailable).toBe(true);
  });
});
