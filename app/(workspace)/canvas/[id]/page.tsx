"use client";

import { useEffect, useMemo } from "react";
import { useParams } from "next/navigation";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { useCloudPinsStore } from "@/lib/store/useCloudPinsStore";
import { NoteEditorRouter } from "@/components/editor/NoteEditorRouter";
import { isCloudNoteId } from "@/lib/cloudNote";
import { isCollabNoteId } from "@/lib/collab/ids";
import { useRemoteNote } from "@/lib/useRemoteNote";
import { MissingNoteMessage, safeDecode, useMissingNote } from "@/lib/useMissingNote";

export default function CanvasPage() {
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
  const localNote = notes.find((n) => n.id === decodedId);

  const remote = useRemoteNote(decodedId, localNote);

  // An unknown address shows a message, never an empty canvas that would
  // save over (or nowhere near) the real file.
  const missing = useMissingNote(decodedId, isCloudOnly || !!localNote);
  const note = remote.note;

  useEffect(() => {
    if (!note) return;
    openTab(note);
    setActiveTab(note.id);
    touchRecent(note.id);
    // Cloud and shared notes are listed in Recent by name.
    if (isCloudOnly) useCloudPinsStore.getState().remember({ id: note.id, title: note.title, type: note.type });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note?.id]);

  if (remote.loading) {
    return <div className="flex h-full items-center justify-center text-sm text-graphite dark:text-graphiteDark">{isSharedWithMe ? "Loading shared canvas…" : "Loading from the cloud…"}</div>;
  }
  if (remote.unavailable) {
    return <div className="flex h-full items-center justify-center text-sm text-graphite dark:text-graphiteDark">{remote.error ?? "This canvas isn't available — it may have been removed from the cloud."}</div>;
  }
  if (missing) return <MissingNoteMessage state={missing} kind="canvas" />;
  if (!note) return null;

  return <NoteEditorRouter note={note} />;
}
