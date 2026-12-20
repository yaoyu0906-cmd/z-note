"use client";

import { useEffect, useState } from "react";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { isCloudNoteId, loadCloudNote } from "@/lib/cloudNote";
import { isCollabNoteId, parseCollabNoteId, titleFromPath } from "@/lib/collab/ids";
import { loadCollabNote } from "@/lib/collab/collabNote";
import { collabApi } from "@/lib/collab/api";
import type { Note } from "@/lib/types/note";

type Loaded = { id: string; note: Note | null; error: string | null };

/**
 * The note behind an address, for notes that don't live in a local folder
 * and must be fetched first: your own cloud-only files (cloud::…) and
 * files someone shared with you (collab::…). Used by the note and canvas
 * pages and by the split view's second pane, so each gets the same
 * loading, "not available" and owner-rename handling.
 */
export function useRemoteNote(
  id: string | null,
  localNote: Note | undefined
): {
  isRemote: boolean;
  isShared: boolean;
  note: Note | null;
  loading: boolean;
  unavailable: boolean;
  error: string | null;
} {
  const isShared = !!id && isCollabNoteId(id);
  const isRemote = !!id && (isCloudNoteId(id) || isShared);
  // Keyed by id, so switching to another address never shows the last
  // one's note (or its "not available") for a moment.
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // Cloud and shared notes can only be fetched once sign-in has loaded.
  // Fetching earlier (right after a page reload) found "no user" and
  // reported the file as unavailable for good.
  const authStatus = useAuthStore((s) => s.status);

  useEffect(() => {
    if (!id || !isRemote || localNote) return;
    if (authStatus === "loading") return;
    let cancelled = false;
    setLoaded((prev) => (prev?.id === id ? null : prev));
    let error: string | null = null;
    const load = isShared
      ? loadCollabNote(id).then((r) => {
          if ("note" in r) return r.note;
          error = r.error;
          return null;
        })
      : loadCloudNote(id);
    load.then((note) => {
      if (cancelled) return;
      setLoaded({ id, note, error });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, isRemote, localNote, authStatus]);

  const current = loaded && loaded.id === id ? loaded : null;
  const fetched = current?.note ?? null;

  // A note shared with you: when the owner renames or moves it (or its
  // shared folder), pick up the new name without a reload. accessTick
  // bumps whenever one of your shares changes.
  const accessTick = useCollabStore((s) => s.accessTick);
  useEffect(() => {
    const fileId = isShared && id ? parseCollabNoteId(id) : null;
    if (!fileId || !fetched || accessTick === 0) return;
    let cancelled = false;
    collabApi
      .state(fileId)
      .then((state) => {
        if (cancelled || !state.path || state.path === fetched.path) return;
        const title = titleFromPath(state.path);
        setLoaded((prev) =>
          prev && prev.id === fetched.id && prev.note ? { ...prev, note: { ...prev.note, path: state.path!, title } } : prev
        );
        useTabsStore.getState().renameTabId(fetched.id, fetched.id, title);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessTick]);

  if (!isRemote) {
    return { isRemote, isShared, note: localNote ?? null, loading: false, unavailable: false, error: null };
  }
  if (localNote) {
    return { isRemote, isShared, note: localNote, loading: false, unavailable: false, error: null };
  }
  return {
    isRemote,
    isShared,
    note: fetched,
    loading: !current,
    unavailable: !!current && !current.note,
    error: current?.error ?? null,
  };
}
