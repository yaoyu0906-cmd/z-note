"use client";

import { useCallback } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";

/** renameNote for the editors' filename header: when renaming the file
 *  gives the note a new id, the page showing it moves to the new address
 *  so it keeps showing the same note. */
export function useRenameNote() {
  const router = useRouter();
  const pathname = usePathname();
  const renameNote = useWorkspaceStore((s) => s.renameNote);

  return useCallback(
    async (noteId: string, updates: { title?: string; path?: string }) => {
      const newId = await renameNote(noteId, updates);
      if (newId === noteId) return;
      for (const base of ["/note", "/canvas"]) {
        if (pathname === `${base}/${encodeURIComponent(noteId)}`) {
          router.replace(`${base}/${encodeURIComponent(newId)}`);
          return;
        }
      }
    },
    [renameNote, pathname, router]
  );
}
