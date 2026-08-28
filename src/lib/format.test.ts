import { describe, expect, it } from "vitest";
import { formatCompact, formatDuration, formatKdaRatio, formatPercent, formatRelative, formatSigned } from "./format";

const now = new Date("2026-08-27T12:00:00Z").getTime();

describe("formatRelative", () => {
  it("handles missing values", () => {
    expect(formatRelative(undefined)).toBe("never");
    expect(formatRelative("not a date")).toBe("never");
  });

  it("scales from seconds to days", () => {
    expect(formatRelative(now - 10_000, now)).toBe("just now");
    expect(formatRelative(now - 3 * 60_000, now)).toBe("3 min ago");
    expect(formatRelative(now - 2 * 3_600_000, now)).toBe("2 h ago");
    expect(formatRelative(now - 30 * 3_600_000, now)).toBe("yesterday");
    expect(formatRelative(now - 5 * 86_400_000, now)).toBe("5 d ago");
  });

  it("falls back to a date after two weeks", () => {
    expect(formatRelative(now - 40 * 86_400_000, now)).toMatch(/Jul/);
  });
});

describe("formatters", () => {
  it("formats durations", () => {
    expect(formatDuration(1694)).toBe("28:14");
    expect(formatDuration(65)).toBe("1:05");
  });

  it("formats compact numbers", () => {
    expect(formatCompact(950)).toBe("950");
    expect(formatCompact(12_345)).toBe("12k");
    expect(formatCompact(1_500)).toBe("1.5k");
    expect(formatCompact(2_000_000)).toBe("2M");
  });

  it("formats percentages and signed numbers", () => {
    expect(formatPercent(57.6)).toBe("58%");
    expect(formatPercent(null)).toBe("—");
    expect(formatSigned(34)).toBe("+34");
    expect(formatSigned(-12)).toBe("−12");
    expect(formatSigned(0)).toBe("±0");
  });

  it("formats KDA ratios", () => {
    expect(formatKdaRatio(10, 0, 5)).toBe("Perfect");
    expect(formatKdaRatio(0, 0, 0)).toBe("0.00");
    expect(formatKdaRatio(6, 3, 9)).toBe("5.00");
  });
});
