/** With Alt held, a Mac types "˜" for N: the key's place on the keyboard
 *  still says which one it was. */
function fromCode(code: string | undefined): string | null {
  const plain = /^(?:Key([A-Z])|Digit(\d))$/.exec(code ?? "");
  if (plain) return plain[1] ?? plain[2];
  return code === "BracketLeft" ? "[" : code === "BracketRight" ? "]" : null;
}

const isPlainCharacter = (key: string) => /^[\x21-\x7e]$/.test(key);

/**
 * Normalizes a KeyboardEvent into the "Ctrl+Alt+Shift+N" style used in
 * ShortcutBinding.keys / CanvasShortcutBinding.keys. Used both when
 * *recording* a new binding (Settings screens) and when *matching* a
 * keydown against the current bindings (the actual shortcut handlers) —
 * those two call sites have to agree byte-for-byte or a freshly recorded
 * shortcut would silently never fire.
 */
export function eventToKeyString(e: KeyboardEvent): string {
  // Some real-world keydown events reach the app with `e.key` missing or
  // empty — notably certain password-manager/autofill interactions in a
  // type="password" field (like the vault passphrase input), and some
  // IME composition events. Treat that as "not a shortcut" rather than
  // crashing, since there's nothing meaningful to normalize.
  if (!e.key) return "";
  // AltGr types a character ("@" on a German keyboard, "ń" on a Polish
  // one), but the browser reports it as Ctrl+Alt.
  if (e.getModifierState?.("AltGraph")) return "";

  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  // Single-character keys (letters, digits, punctuation) are uppercased
  // for a consistent display ("N", "`", "\"); named keys ("Delete",
  // "Escape", "ArrowUp", "Tab", "F1"...) keep their native casing since
  // they're already meant to be read as words, not letters.
  const key = (e.altKey && !isPlainCharacter(e.key) && fromCode(e.code)) || e.key;
  parts.push(key === " " ? "Space" : key.length === 1 ? key.toUpperCase() : key);
  return parts.join("+");
}

/** Option+N on a Mac types a letter ("ñ", "ń"), so in a text box that
 *  comes before any shortcut. On Windows Alt+N types nothing. */
export function isTypingWithAlt(e: KeyboardEvent): boolean {
  if (!e.altKey || e.ctrlKey || e.metaKey || isPlainCharacter(e.key) || !fromCode(e.code)) return false;
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
}

const MODIFIER_KEYS = new Set(["Control", "Shift", "Meta", "Alt", "AltGraph"]);

export function isModifierOnly(e: KeyboardEvent): boolean {
  return Boolean(e.key) && MODIFIER_KEYS.has(e.key);
}
