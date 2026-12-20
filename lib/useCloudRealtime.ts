import { useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { parseCloudNoteId } from "@/lib/cloudNote";
import { isOwnPush } from "@/lib/ownPushes";
import { useDraftStore } from "@/lib/store/useDraftStore";
import { createSharedSubscriptions } from "@/lib/sharedSubscription";

type SyncedRow = { workspace_name: string; path: string; content: string | null };

/** One channel per open cloud note, shared when the note is open in both
 *  split panes (lib/sharedSubscription.ts says why). Key: "<user>|<noteId>". */
const cloudRowChanges = createSharedSubscriptions<SyncedRow>((key, dispatch) => {
  const sep = key.indexOf("|");
  const userId = key.slice(0, sep);
  const noteId = key.slice(sep + 1);
  const supabase = createClient();
  const topic = `synced_files:${noteId}`;
  let channel: ReturnType<typeof supabase.channel> | null = null;
  let closed = false;
  const join = () => {
    if (closed) return;
    channel = supabase
      .channel(topic)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "synced_files", filter: `user_id=eq.${userId}` },
        (payload) => dispatch(payload.new as SyncedRow)
      )
      .subscribe();
  };
  // The note was closed and reopened quickly: its old channel may still be
  // closing, and channel(topic) would hand that one back. Wait for it.
  const stale = supabase.getChannels().find((c) => c.topic === `realtime:${topic}`);
  if (stale && stale.state !== "joined" && stale.state !== "joining") void supabase.removeChannel(stale).then(join);
  else join();
  return () => {
    closed = true;
    if (channel) void supabase.removeChannel(channel);
  };
});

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

    return cloudRowChanges.subscribe(`${userId}|${noteId}`, (row) => {
      if (row.workspace_name !== parsed.workspaceName || row.path !== parsed.path) return;
      if (row.content == null || row.content === getLocalRef.current()) return;
      if (isOwnPush(noteId, row.content)) return;
      if (pausedRef.current()) return;
      if (useDraftStore.getState().isDirty(noteId)) return;
      onRemoteChangeRef.current(row.content);
    });
  }, [noteId]);
}
