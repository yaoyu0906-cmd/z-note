"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CollabSession, type RemoteCursor, type SessionSnapshot, type SyncStrategy } from "@/lib/collab/session";
import { collabApi, type Permission } from "@/lib/collab/api";
import { parseCollabNoteId } from "@/lib/collab/ids";
import { collabNotePermission } from "@/lib/collab/collabNote";
import { defaultColorFor, useCollabPrefs } from "@/lib/collab/colors";
import { parseCloudNoteId } from "@/lib/cloudNote";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useDraftStore } from "@/lib/store/useDraftStore";
import { findShare, isMovePending, knownFileId, rememberFileId, useCollabStore } from "@/lib/store/useCollabStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { claimLive, liveSession, releaseLive, setLiveSession, subscribeLive, subscribeLiveSessions } from "@/lib/collab/liveClaims";
import type { Note } from "@/lib/types/note";

/** Which cloud workspace key + path a note has in its owner's cloud copy. */
export function useCloudLocation(note: Note): { workspaceName: string; path: string } | null {
  const workspaceName = useWorkspaceStore((s) =>
    note.workspaceId ? s.workspaces.find((w) => w.id === note.workspaceId)?.cloudKey ?? undefined : undefined
  );
  return useMemo(() => {
    if (workspaceName) return { workspaceName, path: note.path };
    const cloud = parseCloudNoteId(note.id);
    return cloud ? { workspaceName: cloud.workspaceName, path: cloud.path } : null;
  }, [workspaceName, note.id, note.path]);
}

/**
 * The shared file a note corresponds to, if live collaboration applies:
 *  - a note someone shared with you (`collab::<id>`), or
 *  - your own note (local or cloud) that you've shared, directly or
 *    through a shared folder.
 * Notes nobody else has access to never start a session.
 */
export function useCollabFileId(note: Note): string | null {
  const direct = parseCollabNoteId(note.id);
  const signedIn = useAuthStore((s) => s.status === "signed-in");
  const sharedByMe = useCollabStore((s) => s.sharedByMe);
  const location = useCloudLocation(note);
  const moveTick = useCollabStore((s) => s.moveTick);
  const share = useMemo(
    () => (!direct && location ? findShare(sharedByMe, location.workspaceName, location.path) : undefined),
    [direct, location, sharedByMe]
  );
  const covered = !!share;
  // Shared itself: the share has its id. In a shared folder: looked up.
  const ownId = share && !share.is_folder ? share.resource_id : null;
  const [resolved, setResolved] = useState<string | null>(null);

  useEffect(() => {
    if (direct || !covered || !signedIn || !location) {
      setResolved(null);
      return;
    }
    const { workspaceName, path } = location;
    const known = ownId ?? knownFileId(workspaceName, path);
    if (known) setResolved(known);
    // Just renamed: asked again when the cloud has the new name (moveTick).
    if (ownId || isMovePending(workspaceName, path)) return;
    let cancelled = false;
    collabApi
      .lookup(workspaceName, path)
      .then((row) => {
        if (cancelled) return;
        const id = row && !row.is_folder ? row.id : null;
        rememberFileId(workspaceName, path, id);
        setResolved(id);
      })
      .catch(() => !cancelled && setResolved(known));
    return () => {
      cancelled = true;
    };
  }, [direct, covered, ownId, signedIn, location, moveTick]);

  if (!signedIn) return null;
  return direct ?? resolved;
}

interface UseCollabSessionArgs {
  note: Note;
  /** False until the editor has loaded its content (so the session never
   *  reconciles against an editor that's still empty). */
  enabled: boolean;
  createStrategy: () => SyncStrategy;
  isDirty: () => boolean;
  localBaseline: () => string | null;
}

/**
 * Starts the live collaboration session for a shared note in this editor.
 * `session` is this editor's own session (null in the second split pane of
 * the same shared note, which waits for the claim). `live` is the file's
 * running session in whichever pane holds it: use it for saving, read-only
 * state and pausing other remote updates, so the second pane never saves
 * around the session or says "saved" when nothing reached the shared copy.
 * Cursor drawing stays with `session`.
 */
export function useCollabSession({ note, enabled, createStrategy, isDirty, localBaseline }: UseCollabSessionArgs): {
  session: CollabSession | null;
  live: CollabSession | null;
} {
  const fileId = useCollabFileId(note);
  const user = useAuthStore((s) => s.user);
  const myColor = useCollabPrefs((s) => s.myColor);
  const accessTick = useCollabStore((s) => s.accessTick);
  const [session, setSession] = useState<CollabSession | null>(null);
  // This editor's identity for the one-live-session-per-file claim
  // (lib/collab/liveClaims.ts); claimTick bumps to retry after a release.
  const ownerRef = useRef<symbol | null>(null);
  if (!ownerRef.current) ownerRef.current = Symbol("collab-editor");
  const [claimTick, setClaimTick] = useState(0);

  const createRef = useRef(createStrategy);
  createRef.current = createStrategy;
  const dirtyRef = useRef(isDirty);
  dirtyRef.current = isDirty;
  const baselineRef = useRef(localBaseline);
  baselineRef.current = localBaseline;

  useEffect(() => {
    if (!fileId || !user || !enabled) return;
    const owner = ownerRef.current!;
    // The same shared note is already live in the other pane: wait, and
    // take over when that pane lets go. This pane stays in step meanwhile
    // through the same-note split sync (lib/useDraftFromOtherPane.ts).
    if (!claimLive(fileId, owner)) return subscribeLive(() => setClaimTick((t) => t + 1));
    const initial: Permission = collabNotePermission(note.id) ?? (parseCollabNoteId(note.id) ? "viewer" : "owner");
    const s = new CollabSession({
      fileId,
      noteId: note.id,
      self: {
        userId: user.id,
        name: user.name,
        avatarUrl: user.avatarUrl,
        color: useCollabPrefs.getState().myColor ?? defaultColorFor(user.id),
      },
      permission: initial,
      strategy: createRef.current(),
      isDirty: () => dirtyRef.current(),
      localBaseline: () => baselineRef.current(),
    });
    const { setViewOnly } = useDraftStore.getState();
    setViewOnly(note.id, initial === "viewer");
    s.subscribe(() => {
      const { permission } = s.getSnapshot();
      if (permission) setViewOnly(note.id, permission === "viewer");
    });
    setSession(s);
    setLiveSession(fileId, owner, s);
    return () => {
      s.stop();
      setSession(null);
      releaseLive(fileId, owner);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileId, user?.id, note.id, enabled, claimTick]);

  useEffect(() => {
    if (session && user) session.setSelfColor(myColor ?? defaultColorFor(user.id));
  }, [session, myColor, user]);

  useEffect(() => {
    if (accessTick) void session?.checkAccess();
  }, [accessTick, session]);

  const held = useSyncExternalStore(
    subscribeLiveSessions,
    () => (fileId ? liveSession<CollabSession>(fileId) : null),
    () => null
  );
  return { session, live: session ?? held };
}

const noopSubscribe = () => () => {};
const nullSnapshot = () => null;
const emptyCursors: RemoteCursor[] = [];
const emptyCursorsGetter = () => emptyCursors;

export function useSessionSnapshot(session: CollabSession | null): SessionSnapshot | null {
  return useSyncExternalStore(session?.subscribe ?? noopSubscribe, session?.getSnapshot ?? nullSnapshot, nullSnapshot);
}

export function useSessionCursors(session: CollabSession | null): RemoteCursor[] {
  return useSyncExternalStore(
    session?.subscribeCursors ?? noopSubscribe,
    session?.getCursors ?? emptyCursorsGetter,
    emptyCursorsGetter
  );
}

/** Whether the editor should refuse edits right now. */
export function collabReadOnly(snapshot: SessionSnapshot | null, isCollabNote: boolean): boolean {
  if (!snapshot) return false;
  if (snapshot.status === "revoked") return true;
  if (snapshot.permission === "viewer") return true;
  // Shared-with-me notes have no local copy, and offline collaboration
  // isn't supported yet — pause editing until the connection is back.
  if (isCollabNote && (snapshot.status === "offline" || snapshot.status === "error")) return true;
  return false;
}
