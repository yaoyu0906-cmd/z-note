"use client";

import { useEffect, useMemo } from "react";
import { useParams } from "next/navigation";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { useCloudPinsStore } from "@/lib/store/useCloudPinsStore";
import { NoteEditorRouter } from "@/components/editor/NoteEditorRouter";
import { SCRATCH_PAD_NOTE_ID, SCRATCH_PAD_TITLE } from "@/lib/scratchPad";
import { isCloudNoteId } from "@/lib/cloudNote";
import { isCollabNoteId } from "@/lib/collab/ids";
import { useRemoteNote } from "@/lib/useRemoteNote";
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
  // Access at all, e.g. Safari/iOS) and shared notes need an async fetch
  // before there's a Note to render (lib/useRemoteNote.ts).
  const remote = useRemoteNote(decodedId, localNote);
  const missing = useMissingNote(decodedId, isCloudOnly || !!localNote);
  const note = remote.note;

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

  if (remote.loading) {
    return <div className="flex h-full items-center justify-center text-sm text-graphite dark:text-graphiteDark">{isSharedWithMe ? "Loading shared note…" : "Loading from the cloud…"}</div>;
  }
  if (remote.unavailable) {
    return <div className="flex h-full items-center justify-center text-sm text-graphite dark:text-graphiteDark">{remote.error ?? "This file isn't available — it may have been removed from the cloud."}</div>;
  }
  if (missing) return <MissingNoteMessage state={missing} />;
  if (!note) return null;

  return <NoteEditorRouter note={note} />;
}
