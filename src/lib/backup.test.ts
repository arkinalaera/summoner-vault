import { describe, expect, it } from "vitest";
import type { Account } from "@/types/account";
import { BackupError, createBackup, inspectBackup, mergeAccounts, readBackup } from "./backup";

function account(id: string, name: string): Account {
  return {
    id,
    accountName: "Main",
    summonerName: name,
    region: "EUW",
    rankTier: "Gold",
    rankDivision: "II",
    gamesCount: 40,
    login: `login-${id}`,
    password: `pw-${id}`,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("backup round-trip", () => {
  it("exports and imports a plain backup", async () => {
    const accounts = [account("a", "Alpha#EUW"), account("b", "Beta#EUW")];
    const text = await createBackup(accounts);
    expect(inspectBackup(text).encrypted).toBe(false);
    expect(inspectBackup(text).accountCount).toBe(2);
    expect(await readBackup(text)).toEqual(accounts);
  });

  it("encrypts with a passphrase and hides credentials", async () => {
    const accounts = [account("a", "Alpha#EUW")];
    const text = await createBackup(accounts, "correct horse");
    expect(text).not.toContain("pw-a");
    expect(text).not.toContain("Alpha#EUW");
    expect(inspectBackup(text).encrypted).toBe(true);
    expect(await readBackup(text, "correct horse")).toEqual(accounts);
  });

  it("requires the passphrase and rejects a wrong one", async () => {
    const text = await createBackup([account("a", "Alpha#EUW")], "secret");
    await expect(readBackup(text)).rejects.toMatchObject({ code: "passphrase-required" });
    await expect(readBackup(text, "nope")).rejects.toMatchObject({ code: "wrong-passphrase" });
  });

  it("rejects foreign files", async () => {
    expect(() => inspectBackup("not json")).toThrow(BackupError);
    expect(() => inspectBackup(JSON.stringify({ hello: "world" }))).toThrow(/not a Summoner Vault backup/);
    await expect(readBackup(JSON.stringify({ format: "summoner-vault-backup", version: 1, encrypted: false, accounts: [{}] }))).rejects.toMatchObject({
      code: "invalid-format",
    });
  });

  it("refuses backups from a newer version", () => {
    expect(() => inspectBackup(JSON.stringify({ format: "summoner-vault-backup", version: 99 }))).toThrow(/newer version/);
  });
});

describe("mergeAccounts", () => {
  it("adds new accounts and skips duplicates by id or Riot ID", () => {
    const existing = [account("a", "Alpha#EUW")];
    const imported = [account("a", "Alpha#EUW"), account("z", "alpha#euw"), account("b", "Beta#EUW")];
    const result = mergeAccounts(existing, imported);
    expect(result.added).toBe(1);
    expect(result.skipped).toBe(2);
    expect(result.merged.map((a) => a.id)).toEqual(["a", "b"]);
  });
});
