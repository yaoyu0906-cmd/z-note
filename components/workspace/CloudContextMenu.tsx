"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { closeDeletedTabs, forgetDeleted } from "@/lib/closeDeletedTabs";
import { Pencil, Download, Trash2, UserPlus, FolderInput, Star } from "lucide-react";
import { useCloudPinsStore } from "@/lib/store/useCloudPinsStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import type { NoteType } from "@/lib/types/note";
import { moveCloudItem } from "@/lib/sync";
import { followCloudMove } from "@/lib/cloudMoveTabs";
import { notifyCloudListChanged } from "@/lib/cloudListEvents";
import { Menu, MenuItem, MenuNote, MenuRename } from "@/components/ui";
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
  const [renaming, setRenaming] = useState(false);
  /** Without its ending, like files on this computer. */
  const baseName = name.replace(/\.[^./]+$/, "") || name;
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

  async function commitRename(trimmed: string) {
    const problem = fileNameProblem(trimmed);
    if (problem) return problem;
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

  return (
    <Menu position={position} onClose={onClose}>
      {renaming ? (
        <MenuRename name={baseName} label="New file name" onSubmit={commitRename} onCancel={() => setRenaming(false)} />
      ) : (
        <MenuItem
          icon={Pencil}
          disabled={busy}
          onClick={() => {
            setError(null);
            setRenaming(true);
          }}
        >
          Rename
        </MenuItem>
      )}

      <MenuItem icon={Star} iconClassName={isFavorite ? "fill-current text-accent dark:text-accentDark" : ""} onClick={toggleFavorite}>
        {isFavorite ? "Remove from Favorites" : "Add to Favorites"}
      </MenuItem>

      <MenuItem icon={FolderInput} aria-expanded={showMoveList} onClick={() => setShowMoveList((v) => !v)} disabled={busy}>
        Move to…
      </MenuItem>
      {showMoveList && (
        <CloudMoveDestinationList workspaceName={workspaceName} path={path} isFolder={false} onSelect={handleMove} />
      )}

      {!hasLocalCopy && isFileSystemAccessSupported() && (
        <MenuItem icon={Download} onClick={() => void handleDownload()} disabled={busy}>
          Download
        </MenuItem>
      )}

      <MenuItem
        icon={UserPlus}
        onClick={() => {
          useUIStore.getState().openShare({ kind: "cloud", workspaceName, path, isFolder: false });
          onClose();
        }}
      >
        Share…
      </MenuItem>

      {error && <p className="px-3 py-1.5 text-xs text-red-600 dark:text-red-400">{error}</p>}

      {deleteBlocked ? (
        <MenuNote>
          This file is inside a folder that syncs from your computer, so it can&apos;t be deleted from the cloud
          alone. Delete it in the Local tab, or stop syncing that folder.
        </MenuNote>
      ) : (
        <MenuItem icon={Trash2} danger={confirmingDelete} onClick={() => void handleDelete()} onBlur={() => setConfirmingDelete(false)} disabled={busy}>
          {confirmingDelete ? "Click again to delete" : "Delete from cloud"}
        </MenuItem>
      )}
      {confirmingDelete && (
        <MenuNote>
          {linkedNote && "Only the cloud copy is deleted. The file on your computer stays and stops syncing. "}
          You can restore it from the Trash for 30 days.
        </MenuNote>
      )}
    </Menu>
  );
}
