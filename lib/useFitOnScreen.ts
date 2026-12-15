"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

const MARGIN = 8;
/** Once open, a menu that grows past the bottom scrolls in place as long
 *  as at least this much of it can show; only below that does it move up. */
const MIN_ROOM = 240;

/**
 * Where to put a right-click menu opened at `position` (the mouse) so all
 * of it is on screen, like a desktop menu: it opens upward when there's no
 * room below and leftward when there's no room on the right. A menu taller
 * than the window scrolls. Once it's open it stays put when it grows (a
 * confirm line or a list appearing), so a second click on the same spot
 * (like "Click again to delete") still lands on the same item: it scrolls
 * instead, and only moves up as little as needed when almost none of it
 * would show. Resizing the window places it again from scratch.
 * Use the returned style on the menu (a `fixed` element held in `ref`).
 */
export function useFitOnScreen(ref: RefObject<HTMLElement>, position: { x: number; y: number }): CSSProperties {
  const [style, setStyle] = useState<CSSProperties>({ top: position.y, left: position.x });
  const pos = useRef(position);
  pos.current = position;
  const watched = useRef<{ node: HTMLElement | null; observer: ResizeObserver | null }>({ node: null, observer: null });
  /** Where the menu sits once placed (null: not placed yet). */
  const placed = useRef<{ top: number; left: number } | null>(null);

  const fit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const { x, y } = pos.current;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = el.offsetWidth;
    const h = el.scrollHeight;
    let top: number;
    let left: number;

    if (!placed.current) {
      const shown = Math.min(h, vh - MARGIN * 2);
      top = y + shown + MARGIN > vh ? y - shown : y;
      top = Math.max(MARGIN, Math.min(top, vh - shown - MARGIN));
      left = x + w + MARGIN > vw ? x - w : x;
    } else {
      top = placed.current.top;
      left = placed.current.left;
      const room = vh - MARGIN - top;
      if (h > room && room < Math.min(h, MIN_ROOM)) {
        // Nearly nothing would show below where it is: move up just enough.
        top = Math.max(MARGIN, vh - MARGIN - Math.min(h, MIN_ROOM));
      }
    }
    left = Math.max(MARGIN, Math.min(left, vw - w - MARGIN));
    placed.current = { top, left };

    const room = vh - MARGIN - top;
    const scrolls = h > room;
    setStyle((prev) =>
      prev.top === top && prev.left === left && (prev.maxHeight ?? null) === (scrolls ? room : null)
        ? prev
        : { top, left, ...(scrolls ? { maxHeight: room, overflowY: "auto" } : {}) }
    );
  }, [ref]);

  const refitFromScratch = useCallback(() => {
    placed.current = null;
    fit();
  }, [fit]);

  // Runs after every render, before the screen is painted: the menu may
  // have been swapped for a dialog and back, so watch whichever element
  // is there now.
  useLayoutEffect(() => {
    const el = ref.current;
    if (el !== watched.current.node) {
      // A different element (e.g. a dialog swapped back to the menu):
      // place it afresh.
      placed.current = null;
      watched.current.observer?.disconnect();
      const observer = el ? new ResizeObserver(fit) : null;
      if (el) observer!.observe(el);
      watched.current = { node: el, observer };
    }
    fit();
  });

  useEffect(() => {
    window.addEventListener("resize", refitFromScratch);
    return () => {
      window.removeEventListener("resize", refitFromScratch);
      // The element being watched now (not when this ran). Forget it too,
      // so if this runs again (React does that in development) the next
      // render watches it again instead of thinking it still is.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      watched.current.observer?.disconnect();
      watched.current = { node: null, observer: null };
    };
  }, [refitFromScratch]);

  return style;
}
