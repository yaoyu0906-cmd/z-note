"use client";

import { DEFAULT_CANVAS_SHORTCUTS } from "@/lib/keyboard/shortcuts";
import { useSettingsStore } from "@/lib/store/useSettingsStore";
import { ShortcutList } from "@/components/settings/ShortcutList";

export function CanvasSettings() {
  const canvasSettings = useSettingsStore((s) => s.canvasSettings);
  const setCanvasSetting = useSettingsStore((s) => s.setCanvasSetting);
  const canvasShortcuts = useSettingsStore((s) => s.canvasShortcuts);
  const setCanvasShortcut = useSettingsStore((s) => s.setCanvasShortcut);
  const resetCanvasShortcuts = useSettingsStore((s) => s.resetCanvasShortcuts);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-sm font-semibold text-ink dark:text-inkDark mb-3">Canvas behavior</h2>
        <div className="space-y-3">
          <label className="flex items-center justify-between text-sm">
            <span className="text-ink dark:text-inkDark">Go back to Move after using a tool</span>
            <input
              type="checkbox"
              checked={canvasSettings.switchToMoveAfterTool}
              onChange={(e) => setCanvasSetting("switchToMoveAfterTool", e.target.checked)}
              className="h-4 w-4 accent-accent"
            />
          </label>

          <label className="flex items-center justify-between text-sm">
            <span className="text-ink dark:text-inkDark">Arrow keys move the view</span>
            <input
              type="checkbox"
              checked={canvasSettings.arrowKeyPanEnabled}
              onChange={(e) => setCanvasSetting("arrowKeyPanEnabled", e.target.checked)}
              className="h-4 w-4 accent-accent"
            />
          </label>

          <div className="flex items-center justify-between text-sm">
            <span className={canvasSettings.arrowKeyPanEnabled ? "text-ink dark:text-inkDark" : "text-graphite dark:text-graphiteDark"}>
              How far, in pixels
            </span>
            <input
              type="number"
              min={4}
              max={400}
              disabled={!canvasSettings.arrowKeyPanEnabled}
              value={canvasSettings.panAmount}
              onChange={(e) => setCanvasSetting("panAmount", Math.max(4, Math.min(400, Number(e.target.value) || 0)))}
              className="w-20 h-7 rounded border border-line dark:border-lineDark bg-transparent px-2 text-sm text-ink dark:text-inkDark disabled:opacity-50"
            />
          </div>
        </div>
      </div>

      <ShortcutList
        title="Canvas shortcuts"
        kind="canvas"
        bindings={canvasShortcuts}
        defaults={DEFAULT_CANVAS_SHORTCUTS}
        onChange={setCanvasShortcut}
        onReset={resetCanvasShortcuts}
      />
    </div>
  );
}
