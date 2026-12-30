"use client";

import { AI_MAINTENANCE_MODE } from "@/lib/ai/maintenance";
import { DEFAULT_SHORTCUTS } from "@/lib/keyboard/shortcuts";
import { useSettingsStore } from "@/lib/store/useSettingsStore";
import { ShortcutList } from "@/components/settings/ShortcutList";

export function ShortcutSettings() {
  const shortcuts = useSettingsStore((s) => s.shortcuts);
  const setShortcut = useSettingsStore((s) => s.setShortcut);
  const reset = useSettingsStore((s) => s.resetShortcuts);

  return (
    <ShortcutList
      title="Keyboard shortcuts"
      kind="app"
      bindings={AI_MAINTENANCE_MODE ? shortcuts.filter((s) => s.id !== "ai-panel") : shortcuts}
      defaults={DEFAULT_SHORTCUTS}
      onChange={setShortcut}
      onReset={reset}
      fixed={[{ label: "Go to tab 1 to 9", keys: "Alt+1 to 9" }]}
    />
  );
}
