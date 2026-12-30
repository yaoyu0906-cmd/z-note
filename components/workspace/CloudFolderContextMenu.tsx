"use client";

import { useState } from "react";
import { Plus, FolderPlus, FolderInput, Pencil, Trash2, UserPlus } from "lucide-react";
import { useUIStore } from "@/lib/store/useUIStore";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { usePathname, useRouter } from "next/navigation";
import { closeDeletedTabs, forgetDeleted } from "@/lib/closeDeletedTabs";
import { moveCloudItem } from "@/lib/sync";
import { followCloudMove } from "@/lib/cloudMoveTabs";
import { notifyCloudListChanged } from "@/lib/cloudListEvents";
import { Menu, MenuItem, MenuNote, MenuRename, MenuSeparator } from "@/components/ui";
import { CloudMoveDestinationList } from "@/components/workspace/CloudMoveDestinationList";

import { buildCloudNoteId } from "@/lib/cloudNote";
import { cloudPathTaken, CloudNameTakenError, moveCloudEntry, removeCloudEntry } from "@/lib/sync";
import { findLocalLink } from "@/lib/cloudLocal";
import { assertLocalNameFree, askRenameConflict, LocalNameTakenError } from "@/lib/renameConflict";
import { useRenameNote } from "@/lib/useRenameNote";
import { useSyncStore, resyncAfterMove } from "@/lib/store/useSyncStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { useCloudWorkspaceStore } from "@/lib/store/useCloudWorkspaceStore";
import { fileNameProblem } from "@/lib/fileName";
import { isRouteFor } from "@/lib/noteRoute";

interface CloudFolderContextMenuProps {
  workspaceName: string;
  path: string;
  name: string;
  /** Root group folders aren't a real folder row: they can't be moved,
   *  shared or deleted as a unit. Renaming one only changes the name shown
   *  for the group (cloud_workspaces), never any file's path. */
  isRoot: boolean;
  /** For a root group that an open local folder syncs to: that folder's
   *  name. The group is always shown under it, so it can't be renamed here. */
  linkedFolderName?: string | null;
  position: { x: number; y: number };
  onClose: () => void;
  onChanged: () => void;
  onNewFile: (parentPath: string) => void;
  onNewFolder: (parentPath: string) => void;
}

/** Right-click actions for a cloud folder. If a local folder on this
 *  device syncs to it (see lib/cloudLocal.ts): Rename renames the local
 *  folder too, and Delete removes only the cloud copy — the local folder
 *  stays and stops syncing. Nothing here ever deletes local files. */
export function CloudFolderContextMenu({
  workspaceName,
  path,
  name,
  isRoot,
  linkedFolderName = null,
  position,
  onClose,
  onChanged,
  onNewFile,
  onNewFolder,
}: CloudFolderContextMenuProps) {
  const [renaming, setRenaming] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showMoveList, setShowMoveList] = useState(false);
  const router = useRouter();
  const renameNote = useRenameNote();
  const pathname = usePathname();
  const link = isRoot ? null : findLocalLink(workspaceName, path);
  const linkedFolder = link?.synced && link.folderExists ? link : null;
  // Inside a synced local folder, a cloud-only delete would be undone by
  // the next save, so it isn't offered.
  const deleteBlocked = !!linkedFolder?.coveredByParent;

  async function commitRename(trimmed: string) {
    // A group's display name can be anything; a folder's name can't hold "/".
    const problem = !trimmed ? "Enter a name." : isRoot ? null : fileNameProblem(trimmed);
    if (problem) return problem;
    setRenaming(false);
    const userId = useAuthStore.getState().user?.id;
    if (!userId) return;
    setBusy(true);
    setError(null);
    try {
      if (isRoot) {
        await useCloudWorkspaceStore.getState().renameGroup(workspaceName, trimmed);
        onChanged();
        onClose();
        return;
      }
      await doRename(trimmed);
      onClose();
    } catch (err) {
      if (err instanceof LocalNameTakenError) {
        onClose();
        await askRenameConflict(err, name, doRename, renameNote);
        return;
      }
      setError(err instanceof CloudNameTakenError ? err.message : "Couldn't rename it. Try again.");
      console.error("Cloud folder rename failed.", err);
    } finally {
      setBusy(false);
    }
  }

  /** Re-runnable: the "name already on this computer" dialog calls it again. */
  async function doRename(typed: string) {
    const userId = useAuthStore.getState().user?.id;
    if (!userId) return;
    const parentPath = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    const newPath = parentPath ? `${parentPath}/${typed}` : typed;
    if (newPath === path) return;
    if (linkedFolder) {
      if (newPath.toLowerCase() !== path.toLowerCase() && (await cloudPathTaken(userId, workspaceName, newPath))) {
        throw new CloudNameTakenError(newPath);
      }
      // Another local item already has this name: ask before renaming anything.
      await assertLocalNameFree(linkedFolder.workspaceId, path, parentPath, typed, true);
      // Rename the local folder; its cloud copy is then renamed in place.
      const routeBase = pathname?.startsWith("/canvas/") ? "/canvas" : "/note";
      const activeBefore = useTabsStore.getState().activeTabByPane.primary;
      const wasActiveRoute = activeBefore && isRouteFor(pathname, routeBase, activeBefore);
      const finalPath = await useWorkspaceStore
        .getState()
        .moveFolder({ workspaceId: linkedFolder.workspaceId, path }, linkedFolder.workspaceId, parentPath, typed);
      if (finalPath) await resyncAfterMove(linkedFolder.workspaceId, path, linkedFolder.workspaceId, finalPath, true);
      const activeAfter = useTabsStore.getState().activeTabByPane.primary;
      if (wasActiveRoute && activeAfter && activeAfter !== activeBefore) {
        router.replace(`${routeBase}/${encodeURIComponent(activeAfter)}`);
      }
    } else {
      await moveCloudEntry(userId, workspaceName, path, newPath, true);
      // Open notes inside it move to their new names (the page too), or
      // their next save would bring the old folder back.
      followCloudMove(workspaceName, path, workspaceName, newPath, true, pathname ?? "", router.replace);
    }
    onChanged();
  }


  /** Moves this cloud item to another cloud folder (any group). */
  async function handleMove(toWorkspace: string, folderPath: string) {
    setShowMoveList(false);
    const userId = useAuthStore.getState().user?.id;
    if (!userId) return;
    // Moving only the cloud copy of a folder that syncs with a copy on
    // this computer would split them apart (the next save re-uploads the
    // old place). A cloud-only folder can move freely.
    if (link?.synced && link.folderExists) {
      setError("This syncs with your computer. Move it in your local folder instead; the cloud follows.");
      return;
    }
    const itemName = path.split("/").pop() ?? path;
    const newPath = folderPath ? `${folderPath}/${itemName}` : itemName;
    setBusy(true);
    setError(null);
    try {
      await moveCloudItem(userId, workspaceName, path, toWorkspace, newPath, true);
      followCloudMove(workspaceName, path, toWorkspace, newPath, true, pathname, router.replace);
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

  async function handleDelete() {
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    const userId = useAuthStore.getState().user?.id;
    if (!userId) return;
    setBusy(true);
    try {
      await removeCloudEntry(userId, workspaceName, path, true);
      // The local folder (if any) stays on this computer and stops syncing.
      if (link) useSyncStore.getState().forgetSynced(link.workspaceId, path, true);
      const inside = buildCloudNoteId(workspaceName, path ? `${path}/` : "");
      closeDeletedTabs((id) => id.startsWith(inside), pathname, router.push);
      forgetDeleted((id) => id.startsWith(inside));
      onChanged();
    } finally {
      setBusy(false);
      onClose();
    }
  }

  const renameItem = renaming ? (
    <MenuRename name={name} label="New folder name" onSubmit={commitRename} onCancel={() => setRenaming(false)} />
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
  );
  const errorNote = error && <p className="px-3 py-1 text-xs text-red-600 dark:text-red-400">{error}</p>;

  return (
    <Menu position={position} onClose={onClose}>
      <MenuItem
        icon={Plus}
        onClick={() => {
          onNewFile(path);
          onClose();
        }}
      >
        New file
      </MenuItem>
      <MenuItem
        icon={FolderPlus}
        onClick={() => {
          onNewFolder(path);
          onClose();
        }}
      >
        New folder
      </MenuItem>
      <MenuSeparator />

      {isRoot && linkedFolderName ? (
        <MenuNote>
          Named after your local folder “{linkedFolderName}”. Rename that folder on your computer to rename this.
        </MenuNote>
      ) : (
        renameItem
      )}
      {errorNote}

      {!isRoot && (
        <>
          <MenuItem icon={FolderInput} aria-expanded={showMoveList} onClick={() => setShowMoveList((v) => !v)} disabled={busy}>
            Move to…
          </MenuItem>
          {showMoveList && (
            <CloudMoveDestinationList workspaceName={workspaceName} path={path} isFolder={true} onSelect={handleMove} />
          )}

          <MenuItem
            icon={UserPlus}
            onClick={() => {
              useUIStore.getState().openShare({ kind: "cloud", workspaceName, path, isFolder: true });
              onClose();
            }}
          >
            Share…
          </MenuItem>

          {deleteBlocked ? (
            <MenuNote>
              This folder syncs as part of a synced parent folder on your computer, so it can&apos;t be
              deleted from the cloud alone. Turn off sync for the parent folder first.
            </MenuNote>
          ) : (
            <MenuItem icon={Trash2} danger={confirmingDelete} onClick={() => void handleDelete()} onBlur={() => setConfirmingDelete(false)} disabled={busy}>
              {confirmingDelete ? "Click again to delete folder" : "Delete folder from cloud"}
            </MenuItem>
          )}
          {confirmingDelete && (
            <MenuNote>
              {linkedFolder && "Only the cloud copy is deleted. The folder on your computer stays and stops syncing. "}
              You can restore it from the Trash for 30 days.
            </MenuNote>
          )}
        </>
      )}
    </Menu>
  );
}
