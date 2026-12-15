"use client";

import { useFitOnScreen } from "@/lib/useFitOnScreen";
import { useEffect, useRef, useState } from "react";
import { FilePlus, FolderPlus, FolderInput, Pencil, Trash2, Check, X as XIcon, UserPlus } from "lucide-react";
import { useUIStore } from "@/lib/store/useUIStore";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { usePathname, useRouter } from "next/navigation";
import { closeDeletedTabs, forgetDeleted } from "@/lib/closeDeletedTabs";
import { moveCloudItem } from "@/lib/sync";
import { followCloudMove } from "@/lib/cloudMoveTabs";
import { notifyCloudListChanged } from "@/lib/cloudListEvents";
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
  const menuRef = useRef<HTMLDivElement>(null);
  const fitStyle = useFitOnScreen(menuRef, position);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState(name);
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
    // A group's display name can be anything; a folder's name can't hold "/".
    const problem = !trimmed ? "Enter a name." : isRoot ? null : fileNameProblem(trimmed);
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

  const item = "w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left text-ink dark:text-inkDark hover:bg-accentSoft dark:hover:bg-accentSoftDark disabled:opacity-40";

  function renameControl() {
    return renaming ? (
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
    );
  }

  function errorNote() {
    return error ? <p className="px-3 py-1 text-xs text-red-600 dark:text-red-400">{error}</p> : null;
  }

  return (
    <div
      ref={menuRef}
      style={fitStyle}
      className="fixed z-50 w-52 rounded-md border border-line dark:border-lineDark bg-white dark:bg-surfaceDark shadow-lg py-1.5"
    >
      <button onClick={() => { onNewFile(path); onClose(); }} className={item}>
        <FilePlus size={14} className="shrink-0" /> New File
      </button>
      <button onClick={() => { onNewFolder(path); onClose(); }} className={item}>
        <FolderPlus size={14} className="shrink-0" /> New Folder
      </button>

      {isRoot && <div className="my-1 border-t border-line dark:border-lineDark" />}
      {isRoot && linkedFolderName && (
        <p className="px-3 py-1.5 text-xs text-graphite dark:text-graphiteDark">
          Named after your local folder “{linkedFolderName}”. Rename that folder on your computer to rename this.
        </p>
      )}
      {isRoot && !linkedFolderName && renameControl()}
      {isRoot && errorNote()}

      {!isRoot && (
        <>
          <div className="my-1 border-t border-line dark:border-lineDark" />
          {renameControl()}
          {errorNote()}

          <button onClick={() => setShowMoveList((v) => !v)} disabled={busy} className={item}>
        <FolderInput size={14} className="shrink-0" /> Move to…
      </button>
      {showMoveList && (
        <CloudMoveDestinationList workspaceName={workspaceName} path={path} isFolder={true} onSelect={handleMove} />
      )}

          <button
            onClick={() => {
              useUIStore.getState().openShare({ kind: "cloud", workspaceName, path, isFolder: true });
              onClose();
            }}
            className={item}
          >
            <UserPlus size={14} className="shrink-0" /> Share…
          </button>

          {deleteBlocked ? (
            <p className="px-3 py-1.5 text-xs text-graphite dark:text-graphiteDark">
              This folder syncs as part of a synced parent folder on your computer, so it can&apos;t be
              deleted from the cloud alone. Turn off sync for the parent folder first.
            </p>
          ) : (
          <>
          {confirmingDelete && (
            <p className="px-3 py-1 text-xs text-graphite dark:text-graphiteDark">
              {linkedFolder && "Only the cloud copy is deleted. The folder on your computer stays and stops syncing. "}
              You can restore it from the Trash for 30 days.
            </p>
          )}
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
            {confirmingDelete ? "Click again to delete folder" : "Delete folder from cloud"}
          </button>
          </>
          )}
        </>
      )}
    </div>
  );
}
