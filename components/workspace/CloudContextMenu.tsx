"use client";

import { useFitOnScreen } from "@/lib/useFitOnScreen";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { closeDeletedTabs, forgetDeleted } from "@/lib/closeDeletedTabs";
import { Pencil, Download, Trash2, Check, X as XIcon, UserPlus, FolderInput, Star } from "lucide-react";
import { useCloudPinsStore } from "@/lib/store/useCloudPinsStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import type { NoteType } from "@/lib/types/note";
import { moveCloudItem } from "@/lib/sync";
import { followCloudMove } from "@/lib/cloudMoveTabs";
import { notifyCloudListChanged } from "@/lib/cloudListEvents";
import { CloudMoveDestinationList } from "@/components/workspace/CloudMoveDestinationList";

import { useUIStore } from "@/lib/store/useUIStore";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { cloudPathTaken, CloudNameTakenError, fetchCloudFile, removeCloudEntry } from "@/lib/sync";
import { findLocalLink, withSameExtension } from "@/lib/cloudLocal";
import { assertLocalNameFree, askRenameConflict, LocalNameTakenError } from "@/lib/renameConflict";
import { useSyncStore } from "@/lib/store/useSyncStore";
import { useRenameNote } from "@/lib/useRenameNote";
import { fileNameProblem } from "@/lib/fileName";
import { buildCloudNoteId, isFileSystemAccessSupported } from "@/lib/cloudNote";

/** A rename that couldn't be done, with the message to show. */
class RenameProblem extends Error {}
import { pickSaveLocation, writeFile } from "@/lib/fs/fileSystemAccess";

interface CloudContextMenuProps {
  workspaceName: string;
  path: string;
  name: string;
  hasLocalCopy: boolean;
  position: { x: number; y: number };
  onClose: () => void;
  onChanged: () => void;
}

/** Right-click actions for a cloud file. If a local file on this device
 *  syncs to it (see lib/cloudLocal.ts): Rename renames the local file too,
 *  and Delete removes only the cloud copy — the local file stays and just
 *  stops syncing. Nothing here ever deletes a local file. */
export function CloudContextMenu({ workspaceName, path, name, hasLocalCopy, position, onClose, onChanged }: CloudContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const fitStyle = useFitOnScreen(menuRef, position);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState(name);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showMoveList, setShowMoveList] = useState(false);
  const link = findLocalLink(workspaceName, path);
  const linkedNote = link?.synced ? link.note : null;
  // A file with a copy on this computer is a favorite as that local file
  // (one entry, not two); a cloud-only file as a cloud item.
  const cloudId = buildCloudNoteId(workspaceName, path);
  const localCopy = link?.note ?? null;
  const pinnedFavorite = useCloudPinsStore((s) => s.favorites.some((f) => f.id === cloudId));
  const localFavorite = useWorkspaceStore((s) => (localCopy ? s.notes.find((n) => n.id === localCopy.id)?.isFavorite ?? false : false));
  const isFavorite = localCopy ? localFavorite : pinnedFavorite;

  function toggleFavorite() {
    if (localCopy) useWorkspaceStore.getState().toggleFavorite(localCopy.id);
    else {
      const ext = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase();
      const type = (ext === "note" || ext === "canvas" || ext === "txt" ? ext : "md") as NoteType;
      useCloudPinsStore.getState().toggleFavorite({ id: cloudId, title: name.replace(/\.[^./]+$/, ""), type });
    }
    onClose();
  }
  const renameLocal = useRenameNote();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose();
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [onClose]);

  async function commitRename() {
    const trimmed = renameValue.trim();
    if (trimmed === name) {
      setRenaming(false);
      return;
    }
    const problem = fileNameProblem(trimmed);
    if (problem) {
      // Keep the box open so the name can be fixed.
      setError(problem);
      return;
    }
    setRenaming(false);
    const userId = useAuthStore.getState().user?.id;
    if (!userId) return;
    setBusy(true);
    setError(null);
    const parentPath = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    // Re-runnable: the "name already on this computer" dialog calls it again.
    const doRename = async (typed: string) => {
      const newName = withSameExtension(name, typed);
      const newPath = parentPath ? `${parentPath}/${newName}` : newName;
      if (newPath === path) return;
      if (linkedNote && link) {
        if (newPath.toLowerCase() !== path.toLowerCase() && (await cloudPathTaken(userId, workspaceName, newPath))) {
          throw new CloudNameTakenError(newPath);
        }
        // Another local file already has this name: ask before renaming anything.
        await assertLocalNameFree(link.workspaceId, path, parentPath, newName, false);
        // Rename the local file; that renames this cloud copy in place
        // (same cloud row and id), so the two keep syncing.
        const failed = await renameLocal(linkedNote.id, { path: newPath, title: newName.replace(/\.[^./]+$/, "") });
        if (failed) throw new RenameProblem(failed);
      } else {
        // Same rename as the editor header: an open tab moves to the new name.
        const failed = await renameLocal(buildCloudNoteId(workspaceName, path), {
          path: newPath,
          title: newName.replace(/\.[^./]+$/, ""),
        });
        if (failed) throw new RenameProblem(failed);
      }
      onChanged();
    };
    try {
      await doRename(trimmed);
      onClose();
    } catch (err) {
      if (err instanceof LocalNameTakenError) {
        onClose();
        await askRenameConflict(err, name, doRename, renameLocal);
        return;
      }
      setError(err instanceof CloudNameTakenError || err instanceof RenameProblem ? err.message : "Couldn't rename it. Try again.");
      console.error("Cloud rename failed.", err);
    } finally {
      setBusy(false);
    }
  }


  /** Moves this cloud item to another cloud folder (any group). */
  async function handleMove(toWorkspace: string, folderPath: string) {
    setShowMoveList(false);
    const userId = useAuthStore.getState().user?.id;
    if (!userId) return;
    // Moving only the cloud copy of a file that syncs with a copy on this
    // computer would split them apart (the next save re-uploads the old
    // place). A cloud-only file can move freely, even in a synced group.
    if (link?.synced && link.note) {
      setError("This syncs with your computer. Move it in your local folder instead; the cloud follows.");
      return;
    }
    const itemName = path.split("/").pop() ?? path;
    const newPath = folderPath ? `${folderPath}/${itemName}` : itemName;
    setBusy(true);
    setError(null);
    try {
      await moveCloudItem(userId, workspaceName, path, toWorkspace, newPath, false);
      followCloudMove(workspaceName, path, toWorkspace, newPath, false, pathname, router.replace);
      notifyCloudListChanged();
      onChanged();
      onClose();
    } catch (err) {
      setError(err instanceof CloudNameTakenError ? err.message : "Couldn't move it. Try again.");
      if (!(err instanceof CloudNameTakenError)) console.error("Cloud move failed.", err);
    } finally {
      setBusy(false);
    }
  }

  async function handleDownload() {
    const userId = useAuthStore.getState().user?.id;
    if (!userId) return;
    setBusy(true);
    try {
      const file = await fetchCloudFile(userId, workspaceName, path);
      if (!file || file.content == null) return;
      const picked = await pickSaveLocation(name);
      if (!picked) return;
      await writeFile(picked, file.content);
    } finally {
      setBusy(false);
      onClose();
    }
  }

  async function handleDelete() {
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    const userId = useAuthStore.getState().user?.id;
    if (!userId) return;
    setBusy(true);
    try {
      await removeCloudEntry(userId, workspaceName, path, false);
      // The local copy (if any) stays on this computer and stops syncing.
      if (link?.synced) useSyncStore.getState().forgetSynced(link.workspaceId, path, false);
      const deletedId = buildCloudNoteId(workspaceName, path);
      closeDeletedTabs((id) => id === deletedId, pathname, router.push);
      forgetDeleted((id) => id === deletedId);
      onChanged();
    } finally {
      setBusy(false);
      onClose();
    }
  }

  // Inside a synced local folder, a cloud-only delete would be undone by
  // the next save, so it isn't offered — say what to do instead.
  const deleteBlocked = !!link?.coveredByParent && !!link.note;

  const item = "w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left text-ink dark:text-inkDark hover:bg-accentSoft dark:hover:bg-accentSoftDark disabled:opacity-40";

  return (
    <div
      ref={menuRef}
      style={fitStyle}
      className="fixed z-50 w-52 rounded-md border border-line dark:border-lineDark bg-white dark:bg-surfaceDark shadow-lg py-1.5"
    >
      {renaming ? (
        <div className="flex items-center gap-1 px-2 py-1">
          <input
            autoFocus
            value={renameValue}
            onChange={(e) => {
              setRenameValue(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => e.key === "Enter" && commitRename()}
            className="flex-1 min-w-0 text-sm bg-transparent border-b border-line dark:border-lineDark outline-none text-ink dark:text-inkDark"
          />
          <button onClick={commitRename} className="text-accent dark:text-accentDark shrink-0">
            <Check size={14} />
          </button>
          <button onClick={() => setRenaming(false)} className="text-graphite dark:text-graphiteDark shrink-0">
            <XIcon size={14} />
          </button>
        </div>
      ) : (
        <button onClick={() => setRenaming(true)} disabled={busy} className={item}>
          <Pencil size={14} className="shrink-0" /> Rename
        </button>
      )}

      <button onClick={toggleFavorite} className={item}>
        <Star size={14} className={`shrink-0 ${isFavorite ? "fill-current text-accent dark:text-accentDark" : ""}`} />
        {isFavorite ? "Remove from Favorites" : "Add to Favorites"}
      </button>

      <button onClick={() => setShowMoveList((v) => !v)} disabled={busy} className={item}>
        <FolderInput size={14} className="shrink-0" /> Move to…
      </button>
      {showMoveList && (
        <CloudMoveDestinationList workspaceName={workspaceName} path={path} isFolder={false} onSelect={handleMove} />
      )}

      {!hasLocalCopy && isFileSystemAccessSupported() && (
        <button onClick={handleDownload} disabled={busy} className={item}>
          <Download size={14} className="shrink-0" /> Download locally
        </button>
      )}

      <button
        onClick={() => {
          useUIStore.getState().openShare({ kind: "cloud", workspaceName, path, isFolder: false });
          onClose();
        }}
        className={item}
      >
        <UserPlus size={14} className="shrink-0" /> Share…
      </button>

      {error && <p className="px-3 py-1.5 text-xs text-red-600 dark:text-red-400">{error}</p>}

      {deleteBlocked ? (
        <p className="px-3 py-1.5 text-xs text-graphite dark:text-graphiteDark">
          This file is inside a folder that syncs from your computer, so it can&apos;t be deleted from the cloud
          alone. Delete it in your Explorer, or stop syncing that folder.
        </p>
      ) : (
      <button
        onClick={handleDelete}
        onBlur={() => setConfirmingDelete(false)}
        disabled={busy}
        className={`w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left disabled:opacity-40 ${
          confirmingDelete
            ? "text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40"
            : "text-ink dark:text-inkDark hover:bg-accentSoft dark:hover:bg-accentSoftDark"
        }`}
      >
        <Trash2 size={14} className="shrink-0" />
        {confirmingDelete ? "Click again to delete" : "Delete from cloud"}
      </button>
      )}
      {confirmingDelete && (
        <p className="px-3 pb-1.5 text-xs text-graphite dark:text-graphiteDark">
          {linkedNote && "Only the cloud copy is deleted. The file on your computer stays and stops syncing. "}
          You can restore it from the Trash for 30 days.
        </p>
      )}
    </div>
  );
}
