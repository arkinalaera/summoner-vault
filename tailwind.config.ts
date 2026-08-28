import type { Config } from "tailwindcss";
import animate from "tailwindcss-animate";

const tierNames = [
  "unranked",
  "iron",
  "bronze",
  "silver",
  "gold",
  "platinum",
  "emerald",
  "diamond",
  "master",
  "grandmaster",
  "challenger",
] as const;

const tierColors = Object.fromEntries(
  tierNames.map((name) => [name, `hsl(var(--tier-${name}) / <alpha-value>)`]),
);

export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      fontFamily: {
        sans: ['"Inter Variable"', "Inter", '"Segoe UI"', "system-ui", "sans-serif"],
        display: ['"Sora Variable"', "Sora", '"Inter Variable"', "Inter", "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono"', '"Cascadia Code"', "Consolas", "ui-monospace", "monospace"],
      },
      colors: {
        border: "hsl(var(--border) / <alpha-value>)",
        input: "hsl(var(--input) / <alpha-value>)",
        ring: "hsl(var(--ring) / <alpha-value>)",
        background: "hsl(var(--background) / <alpha-value>)",
        foreground: "hsl(var(--foreground) / <alpha-value>)",
        elevated: "hsl(var(--elevated) / <alpha-value>)",
        primary: {
          DEFAULT: "hsl(var(--primary) / <alpha-value>)",
          foreground: "hsl(var(--primary-foreground) / <alpha-value>)",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary) / <alpha-value>)",
          foreground: "hsl(var(--secondary-foreground) / <alpha-value>)",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive) / <alpha-value>)",
          foreground: "hsl(var(--destructive-foreground) / <alpha-value>)",
        },
        muted: {
          DEFAULT: "hsl(var(--muted) / <alpha-value>)",
          foreground: "hsl(var(--muted-foreground) / <alpha-value>)",
        },
        accent: {
          DEFAULT: "hsl(var(--accent) / <alpha-value>)",
          foreground: "hsl(var(--accent-foreground) / <alpha-value>)",
        },
        popover: {
          DEFAULT: "hsl(var(--popover) / <alpha-value>)",
          foreground: "hsl(var(--popover-foreground) / <alpha-value>)",
        },
        card: {
          DEFAULT: "hsl(var(--card) / <alpha-value>)",
          foreground: "hsl(var(--card-foreground) / <alpha-value>)",
        },
        brass: {
          DEFAULT: "hsl(var(--brass) / <alpha-value>)",
          foreground: "hsl(var(--brass-foreground) / <alpha-value>)",
        },
        win: "hsl(var(--win) / <alpha-value>)",
        loss: "hsl(var(--loss) / <alpha-value>)",
        warning: "hsl(var(--warning) / <alpha-value>)",
        caution: "hsl(var(--caution) / <alpha-value>)",
        info: "hsl(var(--info) / <alpha-value>)",
        tier: tierColors,
        rank: {
          iron: "hsl(var(--rank-iron) / <alpha-value>)",
          bronze: "hsl(var(--rank-bronze) / <alpha-value>)",
          silver: "hsl(var(--rank-silver) / <alpha-value>)",
          gold: "hsl(var(--rank-gold) / <alpha-value>)",
          platinum: "hsl(var(--rank-platinum) / <alpha-value>)",
          emerald: "hsl(var(--rank-emerald) / <alpha-value>)",
          diamond: "hsl(var(--rank-diamond) / <alpha-value>)",
          master: "hsl(var(--rank-master) / <alpha-value>)",
          grandmaster: "hsl(var(--rank-grandmaster) / <alpha-value>)",
          challenger: "hsl(var(--rank-challenger) / <alpha-value>)",
        },
      },
      boxShadow: {
        card: "var(--card-shadow)",
        "card-hover": "var(--card-shadow-hover)",
        glow: "0 0 0 1px hsl(var(--primary) / 0.35), 0 0 24px hsl(var(--primary) / 0.15)",
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      spacing: {
        sidebar: "16rem",
        rail: "4.5rem",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        "collapsible-down": {
          from: { height: "0", opacity: "0" },
          to: { height: "var(--radix-collapsible-content-height)", opacity: "1" },
        },
        "collapsible-up": {
          from: { height: "var(--radix-collapsible-content-height)", opacity: "1" },
          to: { height: "0", opacity: "0" },
        },
        "fade-up": {
          from: { opacity: "0", transform: "translateY(6px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "pulse-dot": {
          "0%, 100%": { boxShadow: "0 0 0 0 hsl(var(--win) / 0.55)" },
          "60%": { boxShadow: "0 0 0 6px hsl(var(--win) / 0)" },
        },
        indeterminate: {
          "0%": { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(250%)" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "collapsible-down": "collapsible-down 0.22s cubic-bezier(0.2, 0.7, 0.2, 1)",
        "collapsible-up": "collapsible-up 0.18s ease-in",
        "fade-up": "fade-up 0.35s cubic-bezier(0.2, 0.7, 0.2, 1) both",
        "pulse-dot": "pulse-dot 2s ease-out infinite",
        indeterminate: "indeterminate 1.4s ease-in-out infinite",
      },
    },
  },
  plugins: [animate],
} satisfies Config;
