"use client";

import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Pipette } from "lucide-react";
import { Button, IconButton } from "@/components/ui";
import { hexToHsv, hsvToHex, parseHex, type Hsv } from "@/lib/editor/hsv";

type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };

const clamp = (n: number, max = 1) => Math.max(0, Math.min(max, n));

/** Where the pointer is inside an element, 0–1 both ways. */
function pointerAt(e: PointerEvent<HTMLElement>) {
  const box = e.currentTarget.getBoundingClientRect();
  return { x: clamp((e.clientX - box.left) / box.width), y: clamp((e.clientY - box.top) / box.height) };
}

/** Follows a press and drag, even past the element's edge. */
function dragHandlers(onMove: (at: { x: number; y: number }) => void) {
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      onMove(pointerAt(e));
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) onMove(pointerAt(e));
    },
  };
}

const THUMB =
  "pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.45)]";
const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-accent dark:focus-visible:ring-accentDark";

interface CustomColorPanelProps {
  /** The color to start from. */
  color?: string | null;
  onApply: (hex: string) => void;
  /** Extra buttons next to Apply. */
  children?: ReactNode;
}

/** Z-Note's own color chooser, used everywhere a custom color can be picked
 *  (never the browser's, which ignores the theme). */
export function CustomColorPanel({ color, onApply, children }: CustomColorPanelProps) {
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(parseHex(color ?? "") ?? "#89b4fa"));
  const hex = hsvToHex(hsv);
  /** What's being typed; null while the field just shows the chosen color. */
  const [typed, setTyped] = useState<string | null>(null);
  const unfinished = typed !== null && !parseHex(typed);
  /** Holds something that can't be a color, not just half of one. */
  const typedIsWrong = typed !== null && !/^\s*#?[0-9a-f]*\s*$/i.test(typed);
  const EyeDropper = typeof window === "undefined" ? undefined : (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper;

  function move(patch: Partial<Hsv>) {
    setTyped(null);
    setHsv((c) => ({ ...c, ...patch }));
  }

  function type(text: string) {
    setTyped(text);
    const parsed = parseHex(text);
    if (parsed) setHsv(hexToHsv(parsed));
  }

  function squareKey(e: KeyboardEvent) {
    const step = e.shiftKey ? 0.1 : 0.01;
    const moves: Record<string, Partial<Hsv>> = {
      ArrowLeft: { s: clamp(hsv.s - step) },
      ArrowRight: { s: clamp(hsv.s + step) },
      ArrowUp: { v: clamp(hsv.v + step) },
      ArrowDown: { v: clamp(hsv.v - step) },
    };
    if (!moves[e.key]) return;
    e.preventDefault();
    move(moves[e.key]);
  }

  function hueKey(e: KeyboardEvent) {
    const step = (e.shiftKey ? 10 : 1) * (e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 1);
    if (!e.key.startsWith("Arrow")) return;
    e.preventDefault();
    move({ h: clamp(hsv.h + step, 359.9) });
  }

  async function pickFromScreen() {
    try {
      const picked = parseHex((await new EyeDropper!().open()).sRGBHex);
      if (picked) move(hexToHsv(picked));
    } catch {
      // Cancelled with Escape: keep the color as it was.
    }
  }

  return (
    <div className="space-y-3">
      <div
        role="slider"
        tabIndex={0}
        aria-label="Color strength and brightness"
        aria-valuenow={Math.round(hsv.s * 100)}
        aria-valuetext={`${Math.round(hsv.s * 100)}% strength, ${Math.round(hsv.v * 100)}% brightness`}
        onKeyDown={squareKey}
        {...dragHandlers(({ x, y }) => move({ s: x, v: 1 - y }))}
        className={`relative h-32 cursor-crosshair touch-none rounded-md ${FOCUS}`}
        style={{
          background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent), hsl(${hsv.h} 100% 50%)`,
        }}
      >
        <span className={THUMB} style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, backgroundColor: hex }} />
      </div>

      <div
        role="slider"
        tabIndex={0}
        aria-label="Hue"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv.h)}
        onKeyDown={hueKey}
        {...dragHandlers(({ x }) => move({ h: Math.min(x * 360, 359.9) }))}
        className={`relative h-3 cursor-pointer touch-none rounded-full ${FOCUS}`}
        style={{ background: "linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)" }}
      >
        <span className={`${THUMB} top-1/2`} style={{ left: `${(hsv.h / 360) * 100}%`, backgroundColor: `hsl(${hsv.h} 100% 50%)` }} />
      </div>

      <div className="flex items-center gap-2">
        <span aria-hidden className="h-7 w-7 shrink-0 rounded-full border border-line dark:border-lineDark" style={{ backgroundColor: hex }} />
        <input
          aria-label="Hex color"
          aria-invalid={typedIsWrong}
          spellCheck={false}
          maxLength={7}
          value={typed ?? hex}
          onChange={(e) => type(e.target.value)}
          onBlur={() => setTyped(null)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || unfinished) return;
            // Applying can close this, and the same Enter would press the
            // button that opened it again.
            e.preventDefault();
            onApply(hex);
          }}
          className={`h-7 min-w-0 flex-1 rounded border bg-transparent px-2 font-mono text-xs text-ink dark:text-inkDark outline-none ${
            typedIsWrong ? "border-red-600 dark:border-red-400" : "border-line dark:border-lineDark focus:border-accent dark:focus:border-accentDark"
          }`}
        />
        {EyeDropper && (
          <IconButton type="button" label="Pick a color from the screen" onClick={pickFromScreen}>
            <Pipette size={14} />
          </IconButton>
        )}
      </div>

      <div className="flex justify-end gap-2">
        {children}
        <Button type="button" size="sm" variant="primary" disabled={unfinished} onClick={() => onApply(hex)}>
          Apply
        </Button>
      </div>
    </div>
  );
}
