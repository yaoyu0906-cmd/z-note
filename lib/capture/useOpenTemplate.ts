"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { useUIStore } from "@/lib/store/useUIStore";
import { dailyNotePath, dailyNoteContent, TODO_PATH, TODO_CONTENT } from "@/lib/capture/names";

/**
 * The home page's Daily Note and To-do cards: open the file (creating it
 * from its template only if it isn't on disk) with the cursor ready.
 * Local only — with no folder open, `needsFolder` asks for one.
 */
export function useOpenTemplate() {
  const router = useRouter();
  const [needsFolder, setNeedsFolder] = useState(false);
  // What the person pressed, re-run after they open a folder.
  const lastActionRef = useRef<(() => Promise<void>) | null>(null);
  const busyRef = useRef(false);

  async function openFile(path: string, content: string) {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      const result = await useWorkspaceStore.getState().openOrCreateFile(path, content);
      if (!result.ok) {
        if (result.reason === "no-workspace") setNeedsFolder(true);
        return;
      }
      setNeedsFolder(false);
      const note = useWorkspaceStore.getState().notes.find((n) => n.id === result.noteId);
      if (!note) return;
      useTabsStore.getState().openTab(note);
      useWorkspaceStore.getState().touchRecent(note.id);
      useUIStore.getState().requestFocusAtEnd(note.id);
      router.push(`/note/${encodeURIComponent(note.id)}`);
    } finally {
      busyRef.current = false;
    }
  }

  // The date is read at the moment of the press, never at render, so a
  // page left open past midnight still opens the right day.
  async function openDailyNote() {
    lastActionRef.current = openDailyNote;
    const now = new Date();
    await openFile(dailyNotePath(now), dailyNoteContent(now));
  }

  async function openTodo() {
    lastActionRef.current = openTodo;
    await openFile(TODO_PATH, TODO_CONTENT);
  }

  async function connect() {
    const connected = await useWorkspaceStore.getState().connectWorkspace();
    if (!connected) return;
    setNeedsFolder(false);
    await lastActionRef.current?.();
  }

  return { openDailyNote, openTodo, needsFolder, connect };
}
