"use client";

import { useEffect, useState } from "react";

/** Open or closed, remembered in this browser under `name`. */
export function useRememberedOpen(name: string, initial = true): [boolean, () => void] {
  const key = `z-note-open:${name}`;
  const [open, setOpen] = useState(initial);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(key);
      if (saved !== null) setOpen(saved === "1");
    } catch {
      // Storage blocked: starts the same every time.
    }
  }, [key]);
  return [
    open,
    () => {
      setOpen(!open);
      try {
        localStorage.setItem(key, open ? "0" : "1");
      } catch {
        // Not remembered.
      }
    },
  ];
}
