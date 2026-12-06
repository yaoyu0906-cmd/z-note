"use client";

import { useEffect, useRef } from "react";
import { create } from "zustand";
import type { Note } from "@/lib/types/note";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useSyncStore } from "@/lib/store/useSyncStore";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { useDraftStore } from "@/lib/store/useDraftStore";
import { fetchCloudFile } from "@/lib/sync";
import { readFile, writeFile } from "@/lib/fs/fileSystemAccess";
import { contentHash, getSyncBase, setSyncBase } from "@/lib/syncBase";

/**
 * When a synced local file is opened, brings in edits made to its cloud
 * copy elsewhere (another computer, or the Cloud list) since this device
 * last synced it. Saving here already uploads automatically; this is the
 * other direction. The fingerprint from lib/syncBase.ts tells which side
 * changed:
 *  - only the cloud changed   -> the newer cloud text is loaded and saved
 *                                to the file on this computer;
 *  - only this file changed   -> it's uploaded, as a save would;
 *  - both changed (or there's no fingerprint yet and the cloud copy is
 *    newer than the file)     -> the person is asked which to keep.
 *    Nothing is overwritten without that answer.
 * Files shared with other people are skipped: live collaboration keeps
 * those in step instead.
 */

export interface SyncConflict {
  title: string;
  resolve: (useCloud: boolean) => Promise<void>;
}

interface SyncConflictState {
  conflicts: SyncConflict[];
  push: (c: SyncConflict) => void;
  shift: () => void;
}

export const useSyncConflictStore = create<SyncConflictState>((set) => ({
  conflicts: [],
  push: (c) => set((s) => ({ conflicts: [...s.conflicts, c] })),
  shift: () => set((s) => ({ conflicts: s.conflicts.slice(1) })),
}));

/** Cloud copy counts as "newer than the file" only past this margin, so
 *  the few seconds between a save and its upload don't count. */
const CLOCK_SLACK_MS = 2000;

function sharedByMe(cloudKey: string, path: string): boolean {
  return useCollabStore
    .getState()
    .sharedByMe.some(
      (e) => e.workspace_name === cloudKey && (e.is_folder ? path.startsWith(`${e.path}/`) : e.path === path)
    );
}

export function useSyncedPullOnOpen(
  note: Note,
  /** Shows new content in the open editor (same as a live cloud update). */
  apply: (content: string) => void,
  /** True while a live collaboration session handles the note. */
  paused: () => boolean
) {
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const workspaceId = note.workspaceId ?? "";
  const loaded = useSyncStore((s) => !!workspaceId && !!s.loadedWorkspaces[workspaceId]);
  const checkedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!loaded || checkedRef.current === note.id) return;
    checkedRef.current = note.id;
    const noteId = note.id;
    const path = note.path;

    void (async () => {
      const userId = useAuthStore.getState().user?.id;
      const cloudKey = useWorkspaceStore.getState().workspaces.find((w) => w.id === workspaceId)?.cloudKey;
      if (!userId || !cloudKey) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      if (!useSyncStore.getState().isSynced(workspaceId, path)) return;
      if (sharedByMe(cloudKey, path)) return;
      const handle = useWorkspaceStore.getState().getFileHandle(noteId);
      if (!handle) return;

      const [local, cloud] = await Promise.all([readFile(handle), fetchCloudFile(userId, cloudKey, path)]);
      if (!cloud || cloud.content == null) return; // Not uploaded yet: the next save does it.
      const cloudText = cloud.content;
      if (local === cloudText) {
        setSyncBase(userId, cloudKey, path, local);
        return;
      }
      // Unsaved edits already open here: leave everything as it is.
      if (useDraftStore.getState().isDirty(noteId)) return;

      const base = getSyncBase(userId, cloudKey, path);
      const localHash = contentHash(local);
      const cloudHash = contentHash(cloudText);
      const currentNote = () => useWorkspaceStore.getState().notes.find((n) => n.id === noteId) ?? note;

      const useCloud = async () => {
        const h = useWorkspaceStore.getState().getFileHandle(noteId) ?? handle;
        await writeFile(h, cloudText);
        setSyncBase(userId, cloudKey, path, cloudText);
        if (!pausedRef.current()) applyRef.current(cloudText);
      };
      const keepLocal = () => useSyncStore.getState().pushIfSynced(workspaceId, currentNote(), local);

      if (base === localHash) return useCloud();
      if (base === cloudHash) return keepLocal();
      if (base === null) {
        const fileTime = (await handle.getFile()).lastModified;
        const cloudTime = new Date(cloud.updatedAt).getTime();
        if (!(cloudTime > fileTime + CLOCK_SLACK_MS)) return keepLocal();
      }
      useSyncConflictStore.getState().push({
        title: note.title || path.split("/").pop() || path,
        resolve: (chooseCloud) => (chooseCloud ? useCloud() : keepLocal()),
      });
    })().catch((err) => console.error("Couldn't check the cloud copy for newer edits.", err));
    // Runs once per opened note, after its workspace's sync state loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, note.id]);
}
