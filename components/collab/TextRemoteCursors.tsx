"use client";

import { forwardRef, type ReactNode } from "react";
import { withAlpha } from "@/lib/collab/colors";

export interface TextCursorMark {
  key: string;
  anchor: number;
  head: number;
  color: string;
  name: string;
}

interface TextRemoteCursorsProps {
  content: string;
  marks: TextCursorMark[];
  /** Matches the textarea's wrapping: markdown doesn't wrap, plain text does. */
  wrap: boolean;
}

/**
 * Other people's cursors and selections over the plain/markdown textarea.
 * A textarea can't style ranges of its own text, so this is a transparent
 * copy of the text laid out with the exact same font metrics, with only
 * the highlights and carets visible. The editor keeps its scroll position
 * in sync, the same way it already does for the syntax highlight layer.
 */
export const TextRemoteCursors = forwardRef<HTMLPreElement, TextRemoteCursorsProps>(function TextRemoteCursors(
  { content, marks, wrap },
  ref
) {
  const len = content.length;
  const clamp = (n: number) => Math.max(0, Math.min(n, len));
  const ranges = marks.map((m) => {
    const a = clamp(m.anchor);
    const h = clamp(m.head);
    return { ...m, from: Math.min(a, h), to: Math.max(a, h), head: h };
  });

  const points = new Set<number>([0, len]);
  for (const r of ranges) {
    points.add(r.from);
    points.add(r.to);
    points.add(r.head);
  }
  const sorted = [...points].sort((a, b) => a - b);

  const nodes: ReactNode[] = [];
  sorted.forEach((p, i) => {
    for (const r of ranges) {
      if (r.head === p) {
        nodes.push(
          <span key={`c-${r.key}`} className="relative inline-block w-0 align-top" style={{ height: "1.5rem" }}>
            <span className="absolute top-0 w-0.5 rounded-sm" style={{ left: -1, height: "1.5rem", background: r.color }} />
            <span
              className="absolute whitespace-nowrap rounded px-1 font-sans text-[10px] font-semibold leading-4 select-none"
              style={{ left: -1, top: -14, background: r.color, color: "#11111b" }}
            >
              {r.name}
            </span>
          </span>
        );
      }
    }
    const next = sorted[i + 1];
    if (next === undefined || next === p) return;
    const covering = ranges.find((r) => r.from <= p && r.to >= next && r.from !== r.to);
    const text = content.slice(p, next);
    nodes.push(
      covering ? (
        <span key={`s-${p}`} style={{ background: withAlpha(covering.color, 0.3) }}>
          {text}
        </span>
      ) : (
        text
      )
    );
  });

  return (
    <pre
      ref={ref}
      aria-hidden
      style={{ scrollbarGutter: "stable" }}
      className={`pointer-events-none absolute inset-0 overflow-hidden p-4 m-0 font-mono text-sm leading-6 text-transparent ${
        wrap ? "whitespace-pre-wrap break-words" : "whitespace-pre"
      }`}
    >
      {nodes}
      {"\n"}
    </pre>
  );
});
