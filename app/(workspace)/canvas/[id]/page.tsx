"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { NoteEditorRouter } from "@/components/editor/NoteEditorRouter";
import { isCloudNoteId, loadCloudNote } from "@/lib/cloudNote";
import { isCollabNoteId } from "@/lib/collab/ids";
import { loadCollabNote } from "@/lib/collab/collabNote";
import type { Note } from "@/lib/types/note";

function draftCanvas(id: string): Note {
  const now = new Date().toISOString();
  return {
    id,
    title: "Untitled Canvas",
    type: "canvas",
    path: `${id}.canvas`,
    tagIds: [],
    isFavorite: false,
    createdAt: now,
    updatedAt: now,
    hasLocalHandle: false,
  };
}

export default function CanvasPage() {
  const params = useParams<{ id: string }>();
  const notes = useWorkspaceStore((s) => s.notes);
  const touchRecent = useWorkspaceStore((s) => s.touchRecent);
  const openTab = useTabsStore((s) => s.openTab);
  const setActiveTab = useTabsStore((s) => s.setActiveTab);

  const decodedId = useMemo(() => decodeURIComponent(params.id), [params.id]);
  // Notes that don't live in a local workspace and must be fetched first:
  // your own cloud-only files, and files someone shared with you.
  const isSharedWithMe = isCollabNoteId(decodedId);
  const isCloudOnly = isCloudNoteId(decodedId) || isSharedWithMe;
  const localNote = notes.find((n) => n.id === decodedId);

  const [cloudNote, setCloudNote] = useState<Note | null>(null);
  const [cloudLoading, setCloudLoading] = useState(isCloudOnly);
  const [cloudMissing, setCloudMissing] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);

  useEffect(() => {
    if (!isCloudOnly || localNote) return;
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
  }, [decodedId, isCloudOnly, localNote]);

  const note = isCloudOnly ? localNote ?? cloudNote : localNote ?? draftCanvas(decodedId);

  useEffect(() => {
    if (!note) return;
    openTab(note);
    setActiveTab(note.id);
    if (!isCloudOnly) touchRecent(note.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note?.id]);

  if (isCloudOnly && !localNote && cloudLoading) {
    return <div className="flex h-full items-center justify-center text-sm text-graphite dark:text-graphiteDark">{isSharedWithMe ? "Loading shared canvas…" : "Loading from the cloud…"}</div>;
  }
  if (isCloudOnly && !localNote && cloudMissing) {
    return <div className="flex h-full items-center justify-center text-sm text-graphite dark:text-graphiteDark">{remoteError ?? "This canvas isn't available — it may have been removed from the cloud."}</div>;
  }
  if (!note) return null;

  return <NoteEditorRouter note={note} />;
}
