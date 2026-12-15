"use client";

import { useCallback } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useDraftStore } from "@/lib/store/useDraftStore";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { useCloudPinsStore } from "@/lib/store/useCloudPinsStore";
import { buildCloudNoteId, parseCloudNoteId } from "@/lib/cloudNote";
import { CloudNameTakenError, moveCloudItem } from "@/lib/sync";
import { isCollabNoteId } from "@/lib/collab/ids";
import { fileNameProblem } from "@/lib/fileName";
import { notifyCloudListChanged } from "@/lib/cloudListEvents";
import { isRouteFor } from "@/lib/noteRoute";

/** Moves the open-note bookkeeping (unsaved text, tab) to a note's new id. */
export function carryOver(oldId: string, newId: string, title: string) {
  useDraftStore.setState((d) => {
    const drafts = { ...d.drafts };
    const savedContent = { ...d.savedContent };
    if (oldId in drafts) {
      drafts[newId] = drafts[oldId];
      delete drafts[oldId];
    }
    if (oldId in savedContent) {
      savedContent[newId] = savedContent[oldId];
      delete savedContent[oldId];
    }
    return { drafts, savedContent };
  });
  // Recent and Favorites follow it too.
  useWorkspaceStore.setState((s) => ({ recentNoteIds: s.recentNoteIds.map((id) => (id === oldId ? newId : id)) }));
  const pinned = useCloudPinsStore.getState().known[oldId];
  if (pinned) useCloudPinsStore.getState().rename(oldId, { ...pinned, id: newId, title });
  const wasDirty = useTabsStore.getState().tabs.find((t) => t.id === oldId)?.isDirty ?? false;
  useTabsStore.getState().renameTabId(oldId, newId, title);
  useTabsStore.getState().setDirty(newId, wasDirty);
}

/** renameNote for the editors' filename header: when renaming the file
 *  gives the note a new id, the page showing it moves to the new address
 *  so it keeps showing the same note. Works for local files and for
 *  cloud-only files. Resolves to a message for the person when the rename
 *  couldn't be done, or null when it was (or nothing needed doing). */
export function useRenameNote() {
  const router = useRouter();
  const pathname = usePathname();
  const renameNote = useWorkspaceStore((s) => s.renameNote);

  return useCallback(
    async (noteId: string, updates: { title?: string; path?: string }): Promise<string | null> => {
      const follow = (newId: string) => {
        for (const base of ["/note", "/canvas"]) {
          if (isRouteFor(pathname, base, noteId)) {
            router.replace(`${base}/${encodeURIComponent(newId)}`);
            return;
          }
        }
      };

      const parts = [...(updates.path ? updates.path.split("/") : []), ...(updates.title !== undefined ? [updates.title] : [])];
      for (const part of parts) {
        const problem = fileNameProblem(part);
        if (problem) return problem;
      }

      if (isCollabNoteId(noteId)) return "Only the owner can rename a shared note.";

      const cloud = parseCloudNoteId(noteId);
      if (cloud) {
        const newPath = updates.path ?? cloud.path;
        if (newPath === cloud.path) return null;
        const userId = useAuthStore.getState().user?.id;
        if (!userId) return "Sign in to rename cloud files.";
        try {
          // "folder/name" moves it, creating the folder if needed, the
          // same as for a local file.
          await moveCloudItem(userId, cloud.workspaceName, cloud.path, cloud.workspaceName, newPath, false);
        } catch (err) {
          if (err instanceof CloudNameTakenError) return err.message;
          console.error("Cloud rename failed.", err);
          return "Couldn't rename it. Try again.";
        }
        const newId = buildCloudNoteId(cloud.workspaceName, newPath);
        const title = (newPath.split("/").pop() ?? newPath).replace(/\.[^./]+$/, "");
        carryOver(noteId, newId, title);
        notifyCloudListChanged();
        follow(newId);
        return null;
      }

      const before = useWorkspaceStore.getState().notes.find((n) => n.id === noteId);
      const newId = await renameNote(noteId, updates);
      if (newId !== noteId) {
        follow(newId);
        return null;
      }
      // Same id although a new path was asked for: the file couldn't be
      // renamed on disk (renameNote logs why and keeps the old name).
      if (updates.path && before && before.path !== updates.path && before.hasLocalHandle) {
        return "Couldn't rename the file. Check that the folder is still available and try again.";
      }
      return null;
    },
    [renameNote, pathname, router]
  );
}
