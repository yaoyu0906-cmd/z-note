import { useSettingsStore } from "@/lib/store/useSettingsStore";
import type { ShortcutAction } from "@/lib/types/shortcuts";

/** The keys for an action as they're set right now, for tooltips. */
export function useShortcutKeys(id: ShortcutAction): string | undefined {
  return useSettingsStore((s) => s.shortcuts.find((b) => b.id === id)?.keys);
}
