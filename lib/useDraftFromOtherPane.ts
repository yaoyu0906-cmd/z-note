"use client";

import { useEffect, useRef } from "react";
import { useDraftStore } from "@/lib/store/useDraftStore";

/**
 * Keeps two editors of the same note in step (split view opens the note
 * in both panes). Every editor writes what it holds to the shared draft
 * (useDraftStore) as it changes; this calls `apply` whenever that draft
 * changes, so the other pane can take the new content in. Without it each
 * pane kept its own copy, and whichever saved last overwrote the other's
 * words.
 *
 * `apply` must ignore content it already holds (its own writes come back
 * here too) and must not write the draft back in a way that changes it,
 * or the two panes would echo each other.
 */
export function useDraftFromOtherPane(noteId: string, apply: (content: string) => void) {
  const applyRef = useRef(apply);
  applyRef.current = apply;
  useEffect(
    () =>
      useDraftStore.subscribe((state, prev) => {
        const next = state.drafts[noteId];
        if (next === undefined || next === prev.drafts[noteId]) return;
        applyRef.current(next);
      }),
    [noteId]
  );
}
