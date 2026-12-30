"use client";

import { useCallback, useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import type { Note, NoteType } from "@/lib/types/note";

export function noteHref(id: string, type: NoteType | null | undefined): string {
  return `${type === "canvas" ? "/canvas" : "/note"}/${encodeURIComponent(id)}`;
}

export function useOpenNote() {
  const router = useRouter();
  return useCallback(
    (note: Note) => {
      useTabsStore.getState().openTab(note);
      useWorkspaceStore.getState().touchRecent(note);
      router.push(noteHref(note.id, note.type));
    },
    [router]
  );
}

/** The id of the note the page is showing, or null (home, settings). */
export function useActiveNoteId(): string | null {
  const pathname = usePathname();
  return useMemo(() => {
    const found = /^\/(?:note|canvas)\/(.+)$/.exec(pathname ?? "");
    if (!found) return null;
    try {
      return decodeURIComponent(found[1]);
    } catch {
      return found[1];
    }
  }, [pathname]);
}
