"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Download, FolderInput, Pencil, Trash2 } from "lucide-react";
import { Fold, Menu, MenuItem, MenuNote, MenuRename, useMenu } from "@/components/ui";
import { FileRow } from "@/components/workspace/FileRow";
import { useSaveBrowserNotes } from "@/components/workspace/SaveToFolder";
import { DRAG_MIME } from "@/components/workspace/dragItem";
import { TreeRow, indent } from "@/components/workspace/TreeRow";
import { isBrowserNote } from "@/lib/fs/browserNotes";
import { closeDeletedTabs } from "@/lib/closeDeletedTabs";
import { downloadBrowserNote } from "@/lib/saveToFolder";
import { fileNameProblem } from "@/lib/fileName";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useFolderSupport } from "@/lib/useFolderSupport";
import { useRememberedOpen } from "@/lib/useRememberedOpen";
import type { Note } from "@/lib/types/note";

/** Files made with no folder open, kept in this browser until they're saved
 *  somewhere. Not shown when there are none. */
export function BrowserFiles() {
  const allNotes = useWorkspaceStore((s) => s.notes);
  const notes = allNotes.filter(isBrowserNote);
  const signedIn = useAuthStore((s) => s.status === "signed-in");
  const canOpenFolders = useFolderSupport();
  const [open, toggle] = useRememberedOpen("no-folder");
  const { menu, close, openAt, openFrom } = useMenu<Note>();
  const save = useSaveBrowserNotes();

  if (notes.length === 0) return null;
  const ids = notes.map((n) => n.id);
  const them = notes.length === 1 ? "it" : "them";

  return (
    <div>
      <TreeRow depth={0} kind="root" label="In this browser" open={open} onPress={toggle} />
      <Fold open={open}>
        {notes.map((note) => (
          <FileRow
            key={note.id}
            note={note}
            depth={1}
            held={menu?.data.id === note.id}
            onMenu={{ at: openAt, from: openFrom }}
            onDragStart={(e) => {
              e.dataTransfer.setData(DRAG_MIME, JSON.stringify({ kind: "file", noteId: note.id }));
              e.dataTransfer.effectAllowed = "move";
            }}
          />
        ))}
        {(canOpenFolders || signedIn) && (
          <button
            type="button"
            disabled={save.busy}
            onClick={(e) => void (canOpenFolders ? save.toFolder(e, ids) : save.toCloud(ids))}
            style={{ marginLeft: indent(1) + 16 }}
            className="rounded px-1 py-0.5 text-[13px] text-accent hover:bg-accentSoft disabled:opacity-50 dark:text-accentDark dark:hover:bg-accentSoftDark"
          >
            {save.busy ? "Saving…" : canOpenFolders ? `Save ${them} to a folder` : `Save ${them} to the cloud`}
          </button>
        )}
        {save.error && <p className="px-2 py-1 text-xs text-red-600 dark:text-red-400">{save.error}</p>}
      </Fold>
      {save.element}
      {menu && (
        <BrowserFileMenu
          note={menu.data}
          position={menu}
          onClose={close}
          onSave={canOpenFolders ? (e) => void save.toFolder(e, [menu.data.id]) : undefined}
        />
      )}
    </div>
  );
}

function BrowserFileMenu({
  note,
  position,
  onClose,
  onSave,
}: {
  note: Note;
  position: { x: number; y: number };
  onClose: () => void;
  onSave?: (e: React.MouseEvent) => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function rename(title: string) {
    const problem = fileNameProblem(title);
    if (problem) return problem;
    await useWorkspaceStore.getState().renameNote(note.id, { title, path: `${title}.${note.type}` });
    onClose();
  }

  async function remove() {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    closeDeletedTabs((id) => id === note.id, pathname ?? "", router.push);
    await useWorkspaceStore.getState().deleteNote(note.id);
    onClose();
  }

  return (
    <Menu position={position} onClose={onClose}>
      {renaming ? (
        <MenuRename name={note.title} label="New file name" onSubmit={rename} onCancel={() => setRenaming(false)} />
      ) : (
        <MenuItem icon={Pencil} onClick={() => setRenaming(true)}>
          Rename
        </MenuItem>
      )}
      {onSave ? (
        <MenuItem
          icon={FolderInput}
          onClick={(e) => {
            onSave(e);
            onClose();
          }}
        >
          Save to a folder…
        </MenuItem>
      ) : (
        <MenuItem
          icon={Download}
          onClick={() => {
            void downloadBrowserNote(note.id);
            onClose();
          }}
        >
          Download
        </MenuItem>
      )}
      <MenuItem icon={Trash2} danger={confirming} onClick={() => void remove()}>
        {confirming ? "Click again to delete" : "Delete"}
      </MenuItem>
      {confirming && <MenuNote>It&apos;s only in this browser, so it can&apos;t be restored.</MenuNote>}
    </Menu>
  );
}
