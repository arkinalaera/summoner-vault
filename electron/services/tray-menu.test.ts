import { describe, expect, it, vi } from "vitest";
import { trayMenuTemplate } from "./tray-menu.cjs";

type Item = { label?: string; type?: string; enabled?: boolean; submenu?: Item[]; click?: () => void };

function template(overrides: Partial<Parameters<typeof trayMenuTemplate>[0]> = {}): Item[] {
  return trayMenuTemplate({
    accounts: [
      { id: "b", summonerName: "Beta#EUW", accountName: "", region: "EUW" },
      { id: "a", summonerName: "Alpha#NA1", accountName: "Main", region: "NA" },
    ],
    canLogin: true,
    onOpen: () => {},
    onConnect: () => {},
    onQuit: () => {},
    ...overrides,
  }) as Item[];
}

function connectMenu(items: Item[]): Item {
  const found = items.find((item) => item.label === "Connect");
  if (!found) throw new Error("no Connect item");
  return found;
}

describe("trayMenuTemplate", () => {
  it("keeps Open first and Quit last around a Connect submenu", () => {
    const items = template();
    expect(items[0].label).toBe("Open");
    expect(items[items.length - 1].label).toBe("Quit");
    expect(connectMenu(items).submenu).toBeDefined();
  });

  it("lists the accounts by label with their region, sorted by name", () => {
    const sub = connectMenu(template()).submenu!;
    expect(sub.map((i) => i.label)).toEqual(["Main — Alpha#NA1 (NA)", "Beta#EUW (EUW)"]);
  });

  it("starts the login of the clicked account", () => {
    const onConnect = vi.fn();
    const sub = connectMenu(template({ onConnect })).submenu!;
    sub[1].click!();
    expect(onConnect).toHaveBeenCalledWith("b");
  });

  it("explains itself when the vault is empty or the client path is missing", () => {
    const empty = connectMenu(template({ accounts: [] }));
    expect(empty.enabled).toBe(false);
    expect(empty.label).toBe("Connect");
    expect(empty.submenu![0].label).toBe("No account in the vault");

    const noPath = connectMenu(template({ canLogin: false }));
    expect(noPath.enabled).toBe(false);
    expect(noPath.submenu![0].label).toBe("Set the Riot client path in Settings first");
  });

  it("calls the open and quit handlers", () => {
    const onOpen = vi.fn();
    const onQuit = vi.fn();
    const items = template({ onOpen, onQuit });
    items[0].click!();
    items[items.length - 1].click!();
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onQuit).toHaveBeenCalledTimes(1);
  });
});
