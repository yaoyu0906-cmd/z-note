"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { currentFocus, giveFocusBack, keepTabInside } from "@/lib/focus";

interface DialogProps {
  open: boolean;
  onClose: () => void;
  /** What a screen reader calls this window. */
  label: string;
  children: ReactNode;
  /** Position near the top like a command palette, vs. centered like a normal modal. */
  placement?: "top" | "center";
  size?: "sm" | "lg";
  /** Off when closing leads somewhere else (a new file opens). */
  returnFocus?: boolean;
}

export function Dialog({ open, onClose, label, children, placement = "center", size = "lg", returnFocus = true }: DialogProps) {
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef({ onClose, returnFocus });
  latest.current = { onClose, returnFocus };

  // Read while drawing: once it's on the page, its text box has the focus.
  const before = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current && typeof document !== "undefined") before.current = currentFocus();
  wasOpen.current = open;

  useEffect(() => {
    if (!open) return;
    if (!box.current?.contains(document.activeElement)) box.current?.focus({ preventScroll: true });
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") latest.current.onClose();
      if (e.defaultPrevented || !box.current) return;
      // Another window on top of this one looks after itself.
      const other = document.activeElement?.closest('[role="dialog"]');
      if (!other || other === box.current) keepTabInside(box.current, e);
    }
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("keydown", handleKey);
      if (latest.current.returnFocus) giveFocusBack(before.current);
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className={`fixed inset-0 z-50 flex justify-center bg-black/20 ${
        placement === "top" ? "items-start pt-24" : "items-center"
      }`}
      onClick={onClose}
    >
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${size === "sm" ? "max-w-xs" : "max-w-lg"} rounded-lg border border-line dark:border-lineDark bg-white dark:bg-surfaceDark shadow-lg outline-none`}
      >
        {children}
      </div>
    </div>
  );
}
