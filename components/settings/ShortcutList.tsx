"use client";

import { useEffect, useRef, useState } from "react";
import { Kbd, Button } from "@/components/ui";
import { eventToKeyString, isModifierOnly } from "@/lib/keyboard/keyString";
import { shortcutProblem } from "@/lib/keyboard/shortcutRules";
import { useSettingsStore } from "@/lib/store/useSettingsStore";

interface GenericBinding {
  id: string;
  label: string;
  keys: string;
  editable: boolean;
}

interface ShortcutListProps<T extends GenericBinding> {
  title: string;
  kind: "app" | "canvas";
  bindings: T[];
  defaults: GenericBinding[];
  onChange: (id: T["id"], keys: string) => void;
  onReset: () => void;
  /** Shown at the end: keys that can't be changed. */
  fixed?: { label: string; keys: string }[];
}

/** Presentational + interaction logic for "press a key to rebind" lists.
 *  Used by both the app-level Keyboard Shortcuts screen and the Canvas
 *  section's tool/action keybinds, so the two never drift into separate
 *  look-and-feel or recording behavior. */
export function ShortcutList<T extends GenericBinding>({
  title,
  kind,
  bindings,
  defaults,
  onChange,
  onReset,
  fixed = [],
}: ShortcutListProps<T>) {
  const [recordingId, setRecordingId] = useState<T["id"] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const changed = bindings.some((b) => defaults.find((d) => d.id === b.id)?.keys !== b.keys);

  useEffect(() => {
    if (recordingId === null) return;
    const id = recordingId;
    function onKey(e: KeyboardEvent) {
      // Before anything else on the page: the keys being picked must not
      // also do what they do now.
      e.preventDefault();
      e.stopImmediatePropagation();
      if (isModifierOnly(e) || e.repeat) return;
      if (e.key === "Escape") {
        setRecordingId(null);
        return;
      }
      const keys = eventToKeyString(e);
      if (!keys) return;
      const { shortcuts, canvasShortcuts } = useSettingsStore.getState();
      const why = shortcutProblem(id, keys, kind, [...shortcuts, ...canvasShortcuts]);
      if (why) {
        setProblem(why);
        return;
      }
      onChangeRef.current(id, keys);
      setRecordingId(null);
    }
    const stop = () => setRecordingId(null);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", stop);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", stop);
    };
  }, [recordingId, kind]);

  const row = "flex min-h-[43px] items-center justify-between gap-3 px-3 py-2";
  return (
    <div>
      <div className="mb-3 flex h-6 items-center justify-between">
        <h2 className="text-sm font-semibold text-ink dark:text-inkDark">{title}</h2>
        {changed && (
          <Button size="sm" variant="ghost" onClick={onReset} data-tip="Put every shortcut in this list back">
            Reset
          </Button>
        )}
      </div>
      <ul className="divide-y divide-line dark:divide-lineDark border border-line dark:border-lineDark rounded-md overflow-hidden">
        {bindings.map((b) => {
          const recording = recordingId === b.id;
          return (
            <li key={b.id} className={row}>
              <div className="min-w-0">
                <span className="text-sm text-ink dark:text-inkDark">{b.label}</span>
                {recording && problem && (
                  <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                    {problem}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {recording ? (
                  <span className="text-xs text-accent dark:text-accentDark">Press the keys…</span>
                ) : (
                  <Kbd>{b.keys}</Kbd>
                )}
                <Button
                  size="sm"
                  aria-label={recording ? "Cancel" : `Change ${b.label}`}
                  className="w-16 justify-center"
                  onClick={() => {
                    setProblem(null);
                    setRecordingId(recording ? null : b.id);
                  }}
                >
                  {recording ? "Cancel" : "Change"}
                </Button>
              </div>
            </li>
          );
        })}
        {fixed.map((f) => (
          <li key={f.label} className={row}>
            <span className="text-sm text-ink dark:text-inkDark">{f.label}</span>
            <Kbd>{f.keys}</Kbd>
          </li>
        ))}
      </ul>
    </div>
  );
}
