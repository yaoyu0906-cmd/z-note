import { useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { parseCloudNoteId } from "@/lib/cloudNote";
import { isOwnPush } from "@/lib/ownPushes";
import { useDraftStore } from "@/lib/store/useDraftStore";

/**
 * Subscribes to Supabase Realtime for one cloud-only file (see
 * lib/cloudNote.ts), calling `onRemoteChange` with the new content
 * whenever *another* device saves an update to this exact row while it's
 * open here. This is what gives cloud-only editing (devices without File
 * System Access — Safari, iOS, etc.) live multi-device updates without
 * polling.
 *
 * No-ops entirely for a non-cloud note id, so editors can call this
 * unconditionally rather than needing their own branch just to opt in.
 *
 * This intentionally doesn't attempt operational-transform-style merging
 * — conflicts still resolve last-write-wins, consistent with the rest of
 * sync (notes shared with other people use lib/collab instead, which does
 * merge). An incoming update is never allowed to touch what the person is
 * typing:
 *  - the echo of this device's OWN save is ignored. It arrives after the
 *    fact, and by then the editor may already hold newer text than the
 *    snapshot that was saved — applying it would roll the editor back to
 *    the older text (the "autosave restored what I'd already typed over"
 *    bug);
 *  - while the note has unsaved local edits, a change from another device
 *    is skipped rather than replacing them; the next save wins, which is
 *    the same last-write-wins rule everything else here follows.
 */
export function useCloudRealtime(
  noteId: string,
  getLocalContent: () => string,
  onRemoteChange: (content: string) => void,
  /** While this returns true (a live collaboration session is handling the
   *  note), this listener stands down so the two never both apply a change. */
  paused: () => boolean = () => false
) {
  const getLocalRef = useRef(getLocalContent);
  getLocalRef.current = getLocalContent;
  const onRemoteChangeRef = useRef(onRemoteChange);
  onRemoteChangeRef.current = onRemoteChange;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    const parsed = parseCloudNoteId(noteId);
    const userId = useAuthStore.getState().user?.id;
    if (!parsed || !userId) return;

    const supabase = createClient();
    const channel = supabase
      .channel(`synced_files:${noteId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "synced_files", filter: `user_id=eq.${userId}` },
        (payload) => {
          const row = payload.new as { workspace_name: string; path: string; content: string | null };
          if (row.workspace_name !== parsed.workspaceName || row.path !== parsed.path) return;
          if (row.content == null || row.content === getLocalRef.current()) return;
          if (isOwnPush(noteId, row.content)) return;
          if (pausedRef.current()) return;
          if (useDraftStore.getState().isDirty(noteId)) return;
          onRemoteChangeRef.current(row.content);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [noteId]);
}
