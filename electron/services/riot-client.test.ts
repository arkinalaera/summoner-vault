import { describe, expect, it } from "vitest";
import { RiotClientApi, riotClientLockfilePath } from "./riot-client.cjs";

describe("riotClientLockfilePath", () => {
  // path.join uses the host separator, so normalise before matching (tests run on Windows).
  const slash = (p: string) => p.replace(/\\/g, "/");
  it("points at the Riot Client Config lockfile on every platform", () => {
    expect(slash(riotClientLockfilePath("win32"))).toMatch(/Riot Games\/Riot Client\/Config\/lockfile$/);
    expect(slash(riotClientLockfilePath("darwin"))).toMatch(/Riot Client\/Config\/lockfile$/);
    expect(slash(riotClientLockfilePath("linux"))).toMatch(/Riot Client\/Config\/lockfile$/);
  });
});

describe("RiotClientApi", () => {
  function api(responses: Record<string, unknown>) {
    const http = {
      request: async ({ path }: { path: string }) => {
        const r = responses[path] as { throw?: Error } | undefined;
        if (r && r.throw) throw r.throw;
        return r;
      },
      mode: "verified",
    };
    return new RiotClientApi({ http: http as never, discover: async () => ({ port: 1234, password: "pw", pid: 1, protocol: "https", name: "Riot Client" }) });
  }
  const notFound = Object.assign(new Error("no auth"), { status: 404 });

  it("reads the signed-in puuid from /rso-auth/v1/authorization", async () => {
    const a = api({ "/rso-auth/v1/authorization": { subject: "puuid-1", currentPlatformId: "EUW1" } });
    expect(await a.signedInPuuid()).toBe("puuid-1");
  });

  it("falls back to userinfo when authorization has no subject", async () => {
    const a = api({ "/rso-auth/v1/authorization": {}, "/rso-auth/v1/authorization/userinfo": { userInfo: JSON.stringify({ sub: "puuid-2", country: "fra" }) } });
    expect(await a.signedInPuuid()).toBe("puuid-2");
  });

  it("returns null when nobody is signed in", async () => {
    const a = api({ "/rso-auth/v1/authorization": { throw: notFound }, "/rso-auth/v1/authorization/userinfo": { throw: notFound } });
    expect(await a.signedInPuuid()).toBeNull();
  });

  it("presses Play through the product launcher", async () => {
    let called: Record<string, unknown> | null = null;
    const http = { request: async (opts: Record<string, unknown>) => { called = opts; return "session-id"; }, mode: "verified" };
    const a = new RiotClientApi({ http: http as never, discover: async () => ({ port: 1, password: "p", pid: 1, protocol: "https", name: "Riot Client" }) });
    await a.launchLeague();
    expect(called).toMatchObject({ method: "POST", path: "/product-launcher/v1/products/league_of_legends/patchlines/live" });
  });

  it("waits for a sign-in and gives up after the timeout", async () => {
    const a = api({ "/rso-auth/v1/authorization": { throw: notFound }, "/rso-auth/v1/authorization/userinfo": { throw: notFound } });
    expect(await a.waitForSignIn({ timeoutMs: 30, intervalMs: 10 })).toBeNull();
    const b = api({ "/rso-auth/v1/authorization": { subject: "puuid-3" } });
    expect(await b.waitForSignIn({ timeoutMs: 1000, intervalMs: 10 })).toBe("puuid-3");
  });
});
