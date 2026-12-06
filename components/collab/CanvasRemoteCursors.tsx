"use client";

import { canvasToScreen, getElementBounds } from "@/lib/canvas/geometry";
import type { CanvasCamera, CanvasElement } from "@/lib/canvas/types";

export interface CanvasCursorMark {
  key: string;
  x: number | null;
  y: number | null;
  selection: string[];
  color: string;
  name: string;
}

/** Other people's pointers (with names) and what they have selected. */
export function CanvasRemoteCursors({
  marks,
  camera,
  elements,
}: {
  marks: CanvasCursorMark[];
  camera: CanvasCamera;
  elements: CanvasElement[];
}) {
  if (marks.length === 0) return null;
  const byId = new Map(elements.map((el) => [el.id, el]));
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {marks.map((m) =>
        m.selection.map((id) => {
          const el = byId.get(id);
          if (!el) return null;
          const b = getElementBounds(el);
          const p = canvasToScreen(camera, b.x, b.y);
          return (
            <div
              key={`${m.key}-${id}`}
              className="absolute rounded-sm"
              style={{
                left: p.x - 4,
                top: p.y - 4,
                width: b.width * camera.zoom + 8,
                height: b.height * camera.zoom + 8,
                border: `2px solid ${m.color}`,
              }}
            />
          );
        })
      )}
      {marks.map((m) => {
        if (m.x == null || m.y == null) return null;
        const p = canvasToScreen(camera, m.x, m.y);
        return (
          <div key={m.key} className="absolute" style={{ left: p.x, top: p.y, transition: "left 60ms linear, top 60ms linear" }}>
            <svg width="16" height="18" viewBox="0 0 16 18" className="drop-shadow-sm">
              <path d="M1 1 L1 15 L5 11 L8 17 L10.5 16 L7.5 10 L13 10 Z" fill={m.color} stroke="#11111b" strokeWidth="1" strokeLinejoin="round" />
            </svg>
            <span
              className="absolute left-3.5 top-4 whitespace-nowrap rounded px-1.5 text-[10px] font-semibold leading-4"
              style={{ background: m.color, color: "#11111b" }}
            >
              {m.name}
            </span>
          </div>
        );
      })}
    </div>
  );
}
