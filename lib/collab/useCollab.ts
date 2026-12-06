"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CollabSession, type RemoteCursor, type SessionSnapshot, type SyncStrategy } from "@/lib/collab/session";
import { collabApi, type Permission } from "@/lib/collab/api";
import { parseCollabNoteId } from "@/lib/collab/ids";
import { collabNotePermission } from "@/lib/collab/collabNote";
import { defaultColorFor, useCollabPrefs } from "@/lib/collab/colors";
import { parseCloudNoteId } from "@/lib/cloudNote";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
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
  const covered = useMemo(
    () =>
      !direct &&
      !!location &&
      sharedByMe.some(
        (e) =>
          e.workspace_name === location.workspaceName &&
          (e.is_folder ? location.path.startsWith(`${e.path}/`) : e.path === location.path)
      ),
    [direct, location, sharedByMe]
  );
  const [resolved, setResolved] = useState<string | null>(null);

  useEffect(() => {
    if (direct || !covered || !signedIn || !location) {
      setResolved(null);
      return;
    }
    let cancelled = false;
    collabApi
      .lookup(location.workspaceName, location.path)
      .then((row) => !cancelled && setResolved(row && !row.is_folder ? row.id : null))
      .catch(() => !cancelled && setResolved(null));
    return () => {
      cancelled = true;
    };
  }, [direct, covered, signedIn, location]);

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

export function useCollabSession({ note, enabled, createStrategy, isDirty, localBaseline }: UseCollabSessionArgs) {
  const fileId = useCollabFileId(note);
  const user = useAuthStore((s) => s.user);
  const myColor = useCollabPrefs((s) => s.myColor);
  const accessTick = useCollabStore((s) => s.accessTick);
  const [session, setSession] = useState<CollabSession | null>(null);

  const createRef = useRef(createStrategy);
  createRef.current = createStrategy;
  const dirtyRef = useRef(isDirty);
  dirtyRef.current = isDirty;
  const baselineRef = useRef(localBaseline);
  baselineRef.current = localBaseline;

  useEffect(() => {
    if (!fileId || !user || !enabled) return;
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
    setSession(s);
    return () => {
      s.stop();
      setSession(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileId, user?.id, note.id, enabled]);

  useEffect(() => {
    if (session && user) session.setSelfColor(myColor ?? defaultColorFor(user.id));
  }, [session, myColor, user]);

  useEffect(() => {
    if (accessTick) void session?.checkAccess();
  }, [accessTick, session]);

  return session;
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
