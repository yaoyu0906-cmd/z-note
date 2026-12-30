"use client";

import { useEffect, useRef, useState } from "react";
import { CustomColorPanel } from "@/components/editor/CustomColorPanel";
import { useFitOnScreen } from "@/lib/useFitOnScreen";

const WIDTH = 240;
const GAP = 8;

interface CustomColorButtonProps {
  /** The color in use now, as shown on screen. */
  color: string;
  /** The color in use isn't one of the swatches next to this button. */
  active: boolean;
  onPick: (hex: string) => void;
}

/** The "+" at the end of a row of swatches. Opens the color chooser right
 *  beside the panel the row is in. */
export function CustomColorButton({ color, active, onPick }: CustomColorButtonProps) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  function toggle() {
    if (at) return setAt(null);
    const button = buttonRef.current!.getBoundingClientRect();
    const panel = buttonRef.current!.closest("[data-zn-panel]")?.getBoundingClientRect() ?? button;
    setAt({ x: panel.left - WIDTH - GAP, y: button.top - GAP });
  }

  return (
    <>
      <button
        ref={buttonRef}
        onClick={toggle}
        data-tip="Custom color"
        aria-label="Custom color"
        aria-expanded={!!at}
        className={`h-6 w-6 rounded-full border flex items-center justify-center text-[10px] ${
          active
            ? "ring-2 ring-accent dark:ring-accentDark ring-offset-1 ring-offset-white dark:ring-offset-surfaceDark"
            : "border-dashed border-graphite dark:border-graphiteDark text-graphite dark:text-graphiteDark"
        }`}
        style={active ? { backgroundColor: color } : undefined}
      >
        {!active && "+"}
      </button>
      {at && (
        <ColorPopover
          at={at}
          color={color}
          button={buttonRef}
          onClose={() => setAt(null)}
          onPick={(hex) => {
            onPick(hex);
            setAt(null);
          }}
        />
      )}
    </>
  );
}

function ColorPopover({
  at,
  color,
  button,
  onClose,
  onPick,
}: {
  at: { x: number; y: number };
  color: string;
  button: React.RefObject<HTMLButtonElement>;
  onClose: () => void;
  onPick: (hex: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const style = useFitOnScreen(ref, at);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    function onDown(e: globalThis.PointerEvent) {
      const target = e.target as Node;
      if (!ref.current?.contains(target) && !button.current?.contains(target)) close.current();
    }
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.stopPropagation(); // only this closes, not the canvas selection too
      close.current();
      button.current?.focus();
    }
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [button]);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Custom color"
      // The canvas has its own keys (arrows pan, letters pick tools).
      onKeyDown={(e) => e.stopPropagation()}
      style={{ ...style, width: WIDTH }}
      className="fixed z-50 rounded-lg border border-line dark:border-lineDark bg-white dark:bg-surfaceDark p-3 shadow-lg"
    >
      <CustomColorPanel color={color} onApply={onPick} />
    </div>
  );
}
