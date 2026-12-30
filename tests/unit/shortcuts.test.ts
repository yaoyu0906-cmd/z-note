import { test } from "node:test";
import assert from "node:assert/strict";
import { eventToKeyString } from "@/lib/keyboard/keyString";
import { DEFAULT_CANVAS_SHORTCUTS, DEFAULT_SHORTCUTS } from "@/lib/keyboard/shortcuts";
import { currentCanvasShortcuts, currentShortcuts, shortcutProblem } from "@/lib/keyboard/shortcutRules";

const all = [...DEFAULT_SHORTCUTS, ...DEFAULT_CANVAS_SHORTCUTS];
const press = (key: string, mods: Partial<KeyboardEvent> & { altGr?: boolean } = {}) =>
  eventToKeyString({ key, getModifierState: (m: string) => m === "AltGraph" && !!mods.altGr, ...mods } as unknown as KeyboardEvent);

test("Alt is kept", () => {
  assert.equal(press("n", { altKey: true, code: "KeyN" }), "Alt+N");
  assert.equal(press("N", { ctrlKey: true, altKey: true, shiftKey: true, code: "KeyN" }), "Ctrl+Alt+Shift+N");
  assert.equal(press("n"), "N");
  assert.equal(press("s", { metaKey: true }), "Ctrl+S");
  assert.equal(press(" ", { ctrlKey: true }), "Ctrl+Space");
});

test("Option on a Mac gives the same keys", () => {
  assert.equal(press("Dead", { altKey: true, code: "KeyN" }), "Alt+N");
  assert.equal(press("¡", { altKey: true, code: "Digit1" }), "Alt+1");
  assert.equal(press("‘", { altKey: true, code: "BracketRight" }), "Alt+]");
});

test("AltGr types, it's never a shortcut", () => {
  assert.equal(press("@", { ctrlKey: true, altKey: true, code: "KeyQ", altGr: true }), "");
});

test("every default can be used, and no two are the same", () => {
  for (const s of DEFAULT_SHORTCUTS) assert.equal(shortcutProblem(s.id, s.keys, "app", all), null, s.keys);
  for (const s of DEFAULT_CANVAS_SHORTCUTS) assert.equal(shortcutProblem(s.id, s.keys, "canvas", all), null, s.keys);
});

test("keys that would get in the way are refused, with the reason", () => {
  const app = (keys: string) => shortcutProblem("new-note", keys, "app", all);
  assert.match(app("N")!, /typing/);
  assert.match(app("Shift+N")!, /typing/);
  assert.match(app("Ctrl+N")!, /browser/);
  for (const keys of ["F5", "Alt+F4", "Ctrl+R", "Ctrl+L", "Alt+D", "Alt+ArrowLeft"]) assert.match(app(keys)!, /browser/, keys);
  for (const keys of ["Tab", "Enter", "Space", "ArrowUp"]) assert.match(shortcutProblem("tool-text", keys, "canvas", all)!, /canvas/, keys);
  assert.match(app("Ctrl+C")!, /editing text/);
  assert.match(app("Alt+3")!, /tabs/);
  assert.match(app("Ctrl+P")!, /Search and commands/);
  assert.equal(app("F2"), null);
  assert.equal(app("Alt+X"), null);
  assert.equal(shortcutProblem("tool-text", "Q", "canvas", all), null);
  assert.match(shortcutProblem("tool-text", "Alt+N", "canvas", all)!, /New file/);
});

test("shortcuts saved by an older version", () => {
  const saved = [
    { id: "new-note", label: "New Note", keys: "Ctrl+N", editable: true },
    { id: "close-tab", label: "Close Tab", keys: "W", editable: true },
    { id: "command-palette", label: "Command Palette", keys: "Ctrl+Shift+P", editable: true },
  ] as Parameters<typeof currentShortcuts>[0];
  const now = currentShortcuts(saved);
  const get = (id: string) => now.find((s) => s.id === id)!;
  assert.equal(get("new-note").keys, "Alt+N");
  assert.equal(get("close-tab").keys, "Alt+W");
  assert.equal(get("command-palette").keys, "Ctrl+Shift+P");
  assert.equal(get("command-palette").label, "Search and commands");
  assert.equal(now.length, DEFAULT_SHORTCUTS.length);
  assert.deepEqual(currentShortcuts(undefined), DEFAULT_SHORTCUTS);
  assert.equal(currentCanvasShortcuts([{ id: "tool-text", label: "x", keys: "Q", editable: true }]).find((s) => s.id === "tool-text")!.keys, "Q");
});
