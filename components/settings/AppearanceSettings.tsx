"use client";

import { useSettingsStore } from "@/lib/store/useSettingsStore";
import { Button } from "@/components/ui";
import type { ThemeMode } from "@/lib/types/theme";

const MODES: { id: ThemeMode; label: string }[] = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

export function AppearanceSettings() {
  const themeMode = useSettingsStore((s) => s.themeMode);
  const setThemeMode = useSettingsStore((s) => s.setThemeMode);

  return (
    <div className="space-y-3">
      <h2 className="text-sm font-semibold text-ink dark:text-inkDark">Theme</h2>
      <div className="flex gap-2">
        {MODES.map((m) => (
          <Button
            key={m.id}
            variant={themeMode === m.id ? "primary" : "secondary"}
            aria-pressed={themeMode === m.id}
            onClick={() => setThemeMode(m.id)}
          >
            {m.label}
          </Button>
        ))}
      </div>
    </div>
  );
}
