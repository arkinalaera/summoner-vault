export const THEME_PRESETS = [
  { id: "dark", name: "Vault", color: "#0b0f1a", hint: "Blue-black steel" },
  { id: "darker", name: "Void", color: "#0a0a0a", hint: "Pure black" },
  { id: "blue", name: "Ocean", color: "#0a1426", hint: "Deep blue" },
  { id: "purple", name: "Nocturne", color: "#150d24", hint: "Violet night" },
  { id: "green", name: "Ionia", color: "#09150f", hint: "Forest green" },
] as const;

export type ThemeId = (typeof THEME_PRESETS)[number]["id"] | "custom";

const THEME_CLASSES = ["theme-darker", "theme-blue", "theme-purple", "theme-green", "theme-custom"];

/** Applies a theme class to <html>. The app is always dark; themes shift the ground hue. */
export function applyTheme(theme: string, customColor?: string): void {
  const root = document.documentElement;
  root.classList.remove(...THEME_CLASSES);
  root.classList.add("dark");
  if (theme !== "dark") {
    root.classList.add(`theme-${theme}`);
  }
  if (theme === "custom" && customColor) {
    const hsl = hexToHSL(customColor);
    root.style.setProperty("--custom-bg-h", String(hsl.h));
    root.style.setProperty("--custom-bg-s", `${hsl.s}%`);
    root.style.setProperty("--custom-bg-l", `${hsl.l}%`);
  }
}

export function hexToHSL(hex: string): { h: number; s: number; l: number } {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!result) return { h: 224, s: 40, l: 7 };

  const r = parseInt(result[1], 16) / 255;
  const g = parseInt(result[2], 16) / 255;
  const b = parseInt(result[3], 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
        break;
      case g:
        h = ((b - r) / d + 2) / 6;
        break;
      case b:
        h = ((r - g) / d + 4) / 6;
        break;
    }
  }

  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}
