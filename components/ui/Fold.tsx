"use client";

import { useEffect, useState, type ReactNode } from "react";

const MS = 160; // matches .zn-fold in globals.css

/** Shows or hides its content by growing or shrinking. Closed content is
 *  taken out of the page once it has finished closing. */
export function Fold({ open, children }: { open: boolean; children: ReactNode }) {
  const [present, setPresent] = useState(open);
  const [grown, setGrown] = useState(open);
  useEffect(() => {
    if (open) setPresent(true);
    else setGrown(false);
    // Opening: a moment at height 0 first, or there's nothing to grow from.
    const timer = setTimeout(() => (open ? setGrown(true) : setPresent(false)), open ? 20 : MS);
    return () => clearTimeout(timer);
  }, [open]);

  if (!present) return null;
  return (
    <div className="zn-fold" data-open={grown}>
      <div>{children}</div>
    </div>
  );
}
