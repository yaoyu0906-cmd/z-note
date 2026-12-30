import type { CanvasShortcutBinding, ShortcutBinding } from "@/lib/types/shortcuts";
import { DEFAULT_CANVAS_SHORTCUTS, DEFAULT_SHORTCUTS } from "@/lib/keyboard/shortcuts";

/** Keys the browser or Windows keeps for itself, so a page never sees them,
 *  or that people need there: reload, go back, find, the address bar. */
const BROWSER_KEYS = new Set([
  "Ctrl+N", "Ctrl+Shift+N", "Ctrl+T", "Ctrl+Shift+T", "Ctrl+W", "Ctrl+Shift+W",
  "Ctrl+Tab", "Ctrl+Shift+Tab", "Ctrl+PageUp", "Ctrl+PageDown",
  "F5", "Shift+F5", "Ctrl+F5", "Ctrl+R", "Ctrl+Shift+R", "F11", "F12", "Ctrl+Shift+I", "Ctrl+F", "Ctrl+L",
  "Alt+D", "Alt+F", "Alt+Home", "Alt+ArrowLeft", "Alt+ArrowRight", "Alt+F4", "Ctrl+F4", "Alt+Space", "Alt+Tab", "Alt+Escape",
]);
/** What these do on a canvas can't be changed. */
const CANVAS_KEYS = /^(Shift\+)?(Tab|Enter|Space|Arrow\w+)$/;
const TEXT_KEYS = /^Ctrl\+(Shift\+)?([ACVXZYIU]|Backspace|Delete|Enter|Home|End|Space|Arrow\w+)$/;
/** Alt+1 to Alt+9: go to that tab (useKeyboardShortcuts.ts). */
export const TAB_KEYS = /^Alt\+([1-9])$/;

/** An app shortcut works everywhere, also while typing, so it can't be a
 *  plain letter. */
function appKeysProblem(keys: string): string | null {
  if (!/^(Ctrl|Alt)\+/.test(keys) && !/^(Shift\+)?F\d+$/.test(keys)) {
    return "Add Ctrl or Alt, so it doesn't get in the way of typing.";
  }
  if (TEXT_KEYS.test(keys)) return `${keys} is for editing text. Try other keys.`;
  return null;
}

/** Why `keys` can't be used for the shortcut `id`, or null. */
export function shortcutProblem(
  id: string,
  keys: string,
  kind: "app" | "canvas",
  all: { id: string; label: string; keys: string }[]
): string | null {
  if (BROWSER_KEYS.has(keys)) return `Your browser or computer uses ${keys}. Try other keys.`;
  if (TAB_KEYS.test(keys)) return "Alt+1 to Alt+9 go to your tabs. Try other keys.";
  if (kind === "canvas" && CANVAS_KEYS.test(keys)) return `${keys} already does something on a canvas. Try other keys.`;
  const problem = kind === "app" ? appKeysProblem(keys) : null;
  if (problem) return problem;
  const taken = all.find((s) => s.id !== id && s.keys === keys);
  return taken ? `${keys} is already used for “${taken.label}”.` : null;
}

/** Shortcuts as saved, maybe by an older version: today's names, anything
 *  new filled in, and keys that can't work (Ctrl+N, or the plain "N" an old
 *  bug saved) back to the default. */
export function currentShortcuts(saved: ShortcutBinding[] | undefined): ShortcutBinding[] {
  return DEFAULT_SHORTCUTS.map((d) => {
    const keys = saved?.find((s) => s.id === d.id)?.keys;
    return keys && !BROWSER_KEYS.has(keys) && !appKeysProblem(keys) ? { ...d, keys } : d;
  });
}

export function currentCanvasShortcuts(saved: CanvasShortcutBinding[] | undefined): CanvasShortcutBinding[] {
  return DEFAULT_CANVAS_SHORTCUTS.map((d) => ({ ...d, keys: saved?.find((s) => s.id === d.id)?.keys || d.keys }));
}
