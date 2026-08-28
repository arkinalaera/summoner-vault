import { useEffect } from "react";

export interface Shortcut {
  /** e.g. "mod+k", "mod+n", "escape", "/" — "mod" is Ctrl on Windows/Linux and ⌘ on macOS */
  combo: string;
  handler: (event: KeyboardEvent) => void;
  /** Allow the shortcut while typing in an input (default: only for combos with a modifier) */
  allowInInputs?: boolean;
}

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

export const MOD_LABEL = isMac ? "⌘" : "Ctrl";

function matches(event: KeyboardEvent, combo: string): boolean {
  const parts = combo.toLowerCase().split("+");
  const key = parts[parts.length - 1];
  const wantsMod = parts.includes("mod");
  const wantsShift = parts.includes("shift");
  const wantsAlt = parts.includes("alt");
  const modPressed = isMac ? event.metaKey : event.ctrlKey;
  if (wantsMod !== modPressed) return false;
  if (wantsShift !== event.shiftKey) return false;
  if (wantsAlt !== event.altKey) return false;
  return event.key.toLowerCase() === key;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

export function useKeyboardShortcuts(shortcuts: Shortcut[]): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      for (const shortcut of shortcuts) {
        if (!matches(event, shortcut.combo)) continue;
        const hasModifier = /mod|alt/.test(shortcut.combo);
        if (!shortcut.allowInInputs && !hasModifier && isTypingTarget(event.target)) continue;
        event.preventDefault();
        shortcut.handler(event);
        return;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shortcuts]);
}
