"use client";

import { FolderInput } from "lucide-react";
import { useSaveBrowserNotes } from "@/components/workspace/SaveToFolder";
import { downloadBrowserNote } from "@/lib/saveToFolder";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useFolderSupport } from "@/lib/useFolderSupport";
import type { Note } from "@/lib/types/note";

/** Above a file that isn't saved anywhere but this browser: says so, and
 *  saves it to a folder (or the cloud) when pressed. */
export function BrowserNoteBar({ note }: { note: Note }) {
  const canOpenFolders = useFolderSupport();
  const signedIn = useAuthStore((s) => s.status === "signed-in");
  const save = useSaveBrowserNotes();
  const link = "shrink-0 font-medium text-accent hover:underline disabled:opacity-50 dark:text-accentDark";

  return (
    <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-white px-3 py-1.5 text-[13px] dark:border-lineDark dark:bg-surfaceDark">
      <span className="text-graphite dark:text-graphiteDark">Kept in this browser only.</span>
      {canOpenFolders && (
        <button type="button" disabled={save.busy} onClick={(e) => void save.toFolder(e, [note.id])} className={`flex items-center gap-1.5 ${link}`}>
          <FolderInput size={14} />
          {save.busy ? "Saving…" : "Save to a folder"}
        </button>
      )}
      {!canOpenFolders && signedIn && (
        <button type="button" disabled={save.busy} onClick={() => void save.toCloud([note.id])} className={link}>
          {save.busy ? "Saving…" : "Save to the cloud"}
        </button>
      )}
      {!canOpenFolders && (
        <button type="button" onClick={() => void downloadBrowserNote(note.id)} className={link}>
          Download
        </button>
      )}
      {save.error && <span className="text-red-600 dark:text-red-400">{save.error}</span>}
      {save.element}
    </div>
  );
}
