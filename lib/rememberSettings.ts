import { currentCanvasShortcuts, currentShortcuts } from "@/lib/keyboard/shortcutRules";
import { DEFAULT_CANVAS_SETTINGS, useSettingsStore } from "@/lib/store/useSettingsStore";

const KEY = "z-note-settings";

type Settings = ReturnType<typeof useSettingsStore.getState>;
const kept = ({ shortcuts, canvasShortcuts, canvasSettings, autosaveEnabled }: Settings) => ({
  shortcuts,
  canvasShortcuts,
  canvasSettings,
  autosaveEnabled,
});

let started = false;

/** Keeps shortcuts, Canvas settings and autosave in this browser, so they
 *  survive a reload without an account. (The theme has its own key, read
 *  before the page shows.) Synced settings load later and win. */
export function rememberSettings(): void {
  if (started) return;
  started = true;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<ReturnType<typeof kept>> | null;
    if (saved) {
      useSettingsStore.setState({
        shortcuts: currentShortcuts(saved.shortcuts),
        canvasShortcuts: currentCanvasShortcuts(saved.canvasShortcuts),
        canvasSettings: { ...DEFAULT_CANVAS_SETTINGS, ...saved.canvasSettings },
        autosaveEnabled: saved.autosaveEnabled ?? true,
      });
    }
  } catch {
    // Storage blocked or unreadable: the defaults apply.
  }
  useSettingsStore.subscribe((now, before) => {
    if (
      now.shortcuts === before.shortcuts &&
      now.canvasShortcuts === before.canvasShortcuts &&
      now.canvasSettings === before.canvasSettings &&
      now.autosaveEnabled === before.autosaveEnabled
    ) {
      return;
    }
    try {
      localStorage.setItem(KEY, JSON.stringify(kept(now)));
    } catch {
      // Storage blocked: they still apply, they're just not remembered.
    }
  });
}
