import { describe, expect, it } from "vitest";
import { formatRank, ladderScore, lpValue, shortRank, tierToken, winrate } from "./rank";

describe("lpValue", () => {
  it("puts Iron IV 0 LP at the origin", () => {
    expect(lpValue("Iron", "IV", 0)).toBe(0);
  });

  it("spans 100 LP per division and 400 per tier", () => {
    expect(lpValue("Iron", "III", 0)).toBe(100);
    expect(lpValue("Bronze", "IV", 0)).toBe(400);
    expect(lpValue("Emerald", "II", 54)).toBe(5 * 400 + 200 + 54);
  });

  it("keeps apex tiers on a shared linear base", () => {
    expect(lpValue("Master", undefined, 0)).toBe(2800);
    expect(lpValue("Grandmaster", undefined, 500)).toBe(3300);
    expect(lpValue("Challenger", undefined, 1200)).toBe(4000);
  });

  it("returns -1 for unranked", () => {
    expect(lpValue("Unranked")).toBe(-1);
    expect(lpValue(undefined)).toBe(-1);
  });
});

describe("ladderScore", () => {
  it("ranks Challenger above Grandmaster even with fewer LP", () => {
    expect(ladderScore("Challenger", undefined, 400)).toBeGreaterThan(ladderScore("Grandmaster", undefined, 900));
  });

  it("orders divisions and LP within a tier", () => {
    expect(ladderScore("Gold", "I", 10)).toBeGreaterThan(ladderScore("Gold", "II", 99));
    expect(ladderScore("Gold", "II", 50)).toBeGreaterThan(ladderScore("Gold", "II", 49));
  });

  it("sorts unranked last", () => {
    expect(ladderScore("Unranked")).toBeLessThan(ladderScore("Iron", "IV", 0));
  });
});

describe("formatRank / shortRank", () => {
  it("formats regular tiers with division and LP", () => {
    expect(formatRank("Emerald", "II", 54)).toBe("Emerald II · 54 LP");
  });

  it("omits the division for apex tiers", () => {
    expect(formatRank("Master", "I", 312)).toBe("Master · 312 LP");
  });

  it("handles unranked", () => {
    expect(formatRank("Unranked")).toBe("Unranked");
    expect(shortRank("Unranked")).toBe("—");
  });

  it("produces compact labels", () => {
    expect(shortRank("Emerald", "II")).toBe("E2");
    expect(shortRank("Grandmaster")).toBe("GM");
    expect(shortRank("Diamond", "IV")).toBe("D4");
  });
});

describe("helpers", () => {
  it("maps tiers to lowercase tokens", () => {
    expect(tierToken("Grandmaster")).toBe("grandmaster");
    expect(tierToken(undefined)).toBe("unranked");
  });

  it("computes winrate or null", () => {
    expect(winrate(7, 3)).toBeCloseTo(70);
    expect(winrate(0, 0)).toBeNull();
    expect(winrate(undefined, undefined)).toBeNull();
  });
});

describe("describeLpValue", () => {
  it("maps absolute values back to a tier and division", async () => {
    const { describeLpValue } = await import("./rank");
    expect(describeLpValue(-1)).toBe("Unranked");
    expect(describeLpValue(0)).toBe("Iron IV");
    expect(describeLpValue(1250)).toBe("Gold IV");
    expect(describeLpValue(2799)).toBe("Diamond I");
    expect(describeLpValue(3100)).toBe("Master+ 300");
  });
});
