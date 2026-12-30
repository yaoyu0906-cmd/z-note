"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Kbd } from "./Kbd";

const WAIT = 350;
const GAP = 6;
const EDGE = 8;

interface Tip {
  text: string;
  keys: string | null;
  box: DOMRect;
}

/** What to say about `el`: `data-tip` always, `data-tip-cut` only when the
 *  text on screen is cut off with "…". */
function tipFor(el: HTMLElement): Omit<Tip, "box"> | null {
  const text = el.dataset.tip ?? (el.scrollWidth > el.clientWidth ? el.dataset.tipCut : undefined);
  return text ? { text, keys: el.dataset.keys || null } : null;
}

/**
 * Z-Note's own tooltips, instead of the browser's plain ones. One of these
 * sits at the top of the app and shows `data-tip` (and `data-keys`, a
 * shortcut) of whatever the mouse or the keyboard is on.
 */
export function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    let current: HTMLElement | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let hiddenAt = 0;
    let showing = false;

    function hide() {
      clearTimeout(timer);
      if (showing) hiddenAt = Date.now();
      showing = false;
      setTip(null);
    }
    function show(el: HTMLElement) {
      const found = el.isConnected ? tipFor(el) : null;
      if (!found) return;
      showing = true;
      setAt(null);
      setTip({ ...found, box: el.getBoundingClientRect() });
    }
    function over(e: PointerEvent) {
      if (e.pointerType === "touch") return;
      const el = (e.target as Element | null)?.closest?.<HTMLElement>("[data-tip],[data-tip-cut]") ?? null;
      if (el === current) return;
      current = el;
      hide();
      // Moving along a row of buttons shows the next one straight away.
      if (el) timer = setTimeout(() => show(el), Date.now() - hiddenAt < 300 ? 60 : WAIT);
    }
    function focused(e: FocusEvent) {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>("[data-tip]");
      if (el?.matches(":focus-visible")) {
        hide();
        show(el);
      }
    }
    function left() {
      current = null;
      hide();
    }
    document.addEventListener("pointerover", over);
    document.addEventListener("focusin", focused);
    document.addEventListener("focusout", hide);
    // Pressing it, typing or scrolling: the tip has done its job.
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("keydown", hide, true);
    document.addEventListener("scroll", hide, true);
    document.documentElement.addEventListener("pointerleave", left);
    window.addEventListener("blur", left);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("focusin", focused);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("keydown", hide, true);
      document.removeEventListener("scroll", hide, true);
      document.documentElement.removeEventListener("pointerleave", left);
      window.removeEventListener("blur", left);
    };
  }, []);

  // Under the thing it's about, centered; above it when there's no room,
  // and never off the screen.
  useLayoutEffect(() => {
    if (!tip || !ref.current) return;
    const { offsetWidth: w, offsetHeight: h } = ref.current;
    const { box } = tip;
    const below = box.bottom + GAP + h + EDGE <= window.innerHeight;
    const left = Math.max(EDGE, Math.min(box.left + box.width / 2 - w / 2, window.innerWidth - w - EDGE));
    setAt({ left: Math.round(left), top: Math.round(below ? box.bottom + GAP : box.top - GAP - h) });
  }, [tip]);

  if (!tip) return null;
  return createPortal(
    <div
      ref={ref}
      role="tooltip"
      style={at ?? { left: 0, top: 0, visibility: "hidden" }}
      className="zn-tooltip pointer-events-none fixed z-[100] flex max-w-xs items-center gap-2 rounded-md border border-line bg-white px-2 py-1 text-xs text-ink shadow-md dark:border-lineDark dark:bg-surfaceDark dark:text-inkDark"
    >
      <span className="min-w-0 break-words">{tip.text}</span>
      {tip.keys && <Kbd>{tip.keys}</Kbd>}
    </div>,
    document.body
  );
}
