"use client";

import { useEffect, useState } from "react";
import { ListTree, X } from "lucide-react";
import { IconButton } from "@/components/ui";

export interface OutlineHeading {
  level: number;
  text: string;
  /** Markdown: the line number (0-based). Rich notes: the document position. */
  at: number;
}

/** Headings of a markdown text, skipping ``` fenced code. */
export function markdownHeadings(content: string): OutlineHeading[] {
  const out: OutlineHeading[] = [];
  let fenced = false;
  content.split("\n").forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      return;
    }
    if (fenced) return;
    const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) out.push({ level: m[1].length, text: m[2], at: i });
  });
  return out;
}

const STORAGE_KEY = "z-note-outline-open";

/** Whether the outline is open, remembered in this browser. Closed by default. */
export function useOutlineOpen(): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      setOpen(localStorage.getItem(STORAGE_KEY) === "1");
    } catch {
      // Storage blocked: stays closed.
    }
  }, []);
  return [
    open,
    (next: boolean) => {
      setOpen(next);
      try {
        localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Storage blocked: just not remembered.
      }
    },
  ];
}

/** The header button that opens and closes the outline. */
export function OutlineButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <IconButton label={open ? "Hide outline" : "Show outline"} active={open} onClick={onToggle}>
      <ListTree size={14} />
    </IconButton>
  );
}

/** A note's headings down the right side; clicking one jumps there. */
export function OutlinePanel({
  headings,
  onJump,
  onClose,
}: {
  headings: OutlineHeading[];
  onJump: (heading: OutlineHeading, index: number) => void;
  onClose: () => void;
}) {
  const minLevel = headings.reduce((m, h) => Math.min(m, h.level), 6);
  return (
    <aside className="w-52 shrink-0 border-l border-line dark:border-lineDark bg-white dark:bg-surfaceDark flex flex-col min-h-0">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-line dark:border-lineDark">
        <span className="text-[11px] uppercase tracking-wide text-graphite dark:text-graphiteDark">Outline</span>
        <button onClick={onClose} aria-label="Hide outline" className="text-graphite dark:text-graphiteDark hover:text-ink dark:hover:text-inkDark">
          <X size={12} />
        </button>
      </div>
      <nav className="flex-1 overflow-y-auto zn-scroll py-1">
        {headings.length === 0 && (
          <p className="px-3 py-1 text-xs text-graphite dark:text-graphiteDark">No headings yet. Add some (# Title) to see them here.</p>
        )}
        {headings.map((h, i) => (
          <button
            key={`${h.at}-${i}`}
            onClick={() => onJump(h, i)}
            title={h.text}
            style={{ paddingLeft: 12 + (h.level - minLevel) * 12 }}
            className={`block w-full text-left pr-3 py-0.5 truncate hover:bg-accentSoft dark:hover:bg-accentSoftDark ${
              h.level === minLevel ? "text-sm text-ink dark:text-inkDark" : "text-xs text-graphite dark:text-graphiteDark"
            }`}
          >
            {h.text}
          </button>
        ))}
      </nav>
    </aside>
  );
}
