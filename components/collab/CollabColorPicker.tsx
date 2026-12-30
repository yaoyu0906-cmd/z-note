"use client";

import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { COLLAB_COLORS } from "@/lib/collab/colors";

interface CollabColorPickerProps {
  color: string;
  label: string;
  onChange: (color: string) => void;
  /** Shown when the colour is a local override that can be cleared. */
  onReset?: () => void;
}

/** The small coloured dot next to a name; click it to pick another colour. */
export function CollabColorPicker({ color, label, onChange, onReset }: CollabColorPickerProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDown(e: PointerEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  return (
    <span ref={ref} className="relative inline-flex">
      <button
        type="button"
        aria-label={label}
        data-tip={label}
        onClick={() => setOpen((v) => !v)}
        className="h-3.5 w-3.5 rounded-full border border-black/10 dark:border-white/20 hover:scale-110 transition-transform"
        style={{ backgroundColor: color }}
      />
      {open && (
        <span className="absolute left-0 top-full z-50 mt-1.5 w-[132px] rounded-md border border-line dark:border-lineDark bg-white dark:bg-surfaceDark shadow-lg p-2">
          <span className="grid grid-cols-6 gap-1.5">
            {COLLAB_COLORS.map((c) => (
              <button
                type="button"
                key={c}
                aria-label={`Use ${c}`}
                onClick={() => {
                  onChange(c);
                  setOpen(false);
                }}
                className="relative h-4 w-4 rounded-full border border-black/10 dark:border-white/20"
                style={{ backgroundColor: c }}
              >
                {c.toLowerCase() === color.toLowerCase() && (
                  <Check size={10} className="absolute inset-0 m-auto text-[#11111b]" strokeWidth={3} />
                )}
              </button>
            ))}
          </span>
          {onReset && (
            <button
              type="button"
              onClick={() => {
                onReset();
                setOpen(false);
              }}
              className="mt-2 w-full text-left text-[11px] text-graphite dark:text-graphiteDark hover:text-ink dark:hover:text-inkDark"
            >
              Use their color
            </button>
          )}
        </span>
      )}
    </span>
  );
}
