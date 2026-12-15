"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { useCloudPinsStore } from "@/lib/store/useCloudPinsStore";
import { NoteEditorRouter } from "@/components/editor/NoteEditorRouter";
import { SCRATCH_PAD_NOTE_ID, SCRATCH_PAD_TITLE } from "@/lib/scratchPad";
import { isCloudNoteId, loadCloudNote } from "@/lib/cloudNote";
import { isCollabNoteId, parseCollabNoteId, titleFromPath } from "@/lib/collab/ids";
import { loadCollabNote } from "@/lib/collab/collabNote";
import { collabApi } from "@/lib/collab/api";
import { useCollabStore } from "@/lib/store/useCollabStore";
import type { Note } from "@/lib/types/note";
import { MissingNoteMessage, safeDecode, useMissingNote } from "@/lib/useMissingNote";

function draftNote(id: string): Note {
  const now = new Date().toISOString();
  return {
    id,
    title: id === SCRATCH_PAD_NOTE_ID ? SCRATCH_PAD_TITLE : "Untitled",
    type: "md",
    path: `${id}.md`,
    tagIds: [],
    isFavorite: false,
    createdAt: now,
    updatedAt: now,
    hasLocalHandle: false,
  };
}

export default function NotePage() {
  const params = useParams<{ id: string }>();
  const notes = useWorkspaceStore((s) => s.notes);
  const touchRecent = useWorkspaceStore((s) => s.touchRecent);
  const openTab = useTabsStore((s) => s.openTab);
  const setActiveTab = useTabsStore((s) => s.setActiveTab);

  const decodedId = useMemo(() => safeDecode(params.id), [params.id]);
  // Notes that don't live in a local workspace and must be fetched first:
  // your own cloud-only files, and files someone shared with you.
  const isSharedWithMe = isCollabNoteId(decodedId);
  const isCloudOnly = isCloudNoteId(decodedId) || isSharedWithMe;

  // Only "new" and the scratch pad are drafts. Any other address must be
  // a real note: an unknown one shows a message, never an empty editor.
  const isDraftId = decodedId === "new" || decodedId === SCRATCH_PAD_NOTE_ID;
  const localNote = isDraftId
    ? notes.find((n) => n.id === decodedId) ?? draftNote(decodedId)
    : notes.find((n) => n.id === decodedId);

  // Cloud-only notes (synced but with no local copy on this device —
  // either never downloaded, or this browser can't use File System
  // Access at all, e.g. Safari/iOS) need an async fetch before there's a
  // Note to render, unlike the local/draft cases which resolve
  // synchronously above.
  const [cloudNote, setCloudNote] = useState<Note | null>(null);
  const [cloudLoading, setCloudLoading] = useState(isCloudOnly);
  const [cloudMissing, setCloudMissing] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  // Cloud and shared notes can only be fetched once sign-in has loaded.
  // Fetching earlier (right after a page reload) found "no user" and
  // reported the file as unavailable for good.
  const authStatus = useAuthStore((s) => s.status);

  useEffect(() => {
    if (!isCloudOnly || localNote) return;
    if (authStatus === "loading") return;
    let cancelled = false;
    setCloudLoading(true);
    setCloudMissing(false);
    setRemoteError(null);
    const load = isSharedWithMe
      ? loadCollabNote(decodedId).then((r) => {
          if ("note" in r) return r.note;
          setRemoteError(r.error);
          return null;
        })
      : loadCloudNote(decodedId);
    load.then((note) => {
      if (cancelled) return;
      setCloudNote(note);
      setCloudMissing(!note);
      setCloudLoading(false);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decodedId, isCloudOnly, localNote, authStatus]);

  const missing = useMissingNote(decodedId, isCloudOnly || !!localNote);
  const note = isCloudOnly ? localNote ?? cloudNote : localNote ?? null;

  // A note shared with you: when the owner renames or moves it (or its
  // shared folder), pick up the new name without a reload. accessTick
  // bumps whenever one of your shares changes.
  const accessTick = useCollabStore((s) => s.accessTick);
  useEffect(() => {
    const fileId = isSharedWithMe ? parseCollabNoteId(decodedId) : null;
    if (!fileId || !cloudNote || accessTick === 0) return;
    let cancelled = false;
    collabApi
      .state(fileId)
      .then((state) => {
        if (cancelled || !state.path || state.path === cloudNote.path) return;
        const title = titleFromPath(state.path);
        setCloudNote({ ...cloudNote, path: state.path, title });
        useTabsStore.getState().renameTabId(cloudNote.id, cloudNote.id, title);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessTick]);

  useEffect(() => {
    if (!note) return;
    openTab(note);
    setActiveTab(note.id);
    if (params.id !== "new" && decodedId !== SCRATCH_PAD_NOTE_ID) {
      touchRecent(note.id);
      // Cloud and shared notes are listed in Recent by name.
      if (isCloudOnly) useCloudPinsStore.getState().remember({ id: note.id, title: note.title, type: note.type });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note?.id]);

  if (isCloudOnly && !localNote && cloudLoading) {
    return <div className="flex h-full items-center justify-center text-sm text-graphite dark:text-graphiteDark">{isSharedWithMe ? "Loading shared note…" : "Loading from the cloud…"}</div>;
  }
  if (isCloudOnly && !localNote && cloudMissing) {
    return <div className="flex h-full items-center justify-center text-sm text-graphite dark:text-graphiteDark">{remoteError ?? "This file isn't available — it may have been removed from the cloud."}</div>;
  }
  if (missing) return <MissingNoteMessage state={missing} />;
  if (!note) return null;

  return <NoteEditorRouter note={note} />;
}
