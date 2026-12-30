"use client";

import { useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { Plus, FolderPlus, FolderInput, Trash2, Star, Cloud, CloudUpload, UserPlus, Pencil } from "lucide-react";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { useUIStore } from "@/lib/store/useUIStore";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useSyncStore, resyncAfterMove } from "@/lib/store/useSyncStore";
import { Menu, MenuItem, MenuNote, MenuRename, MenuSeparator } from "@/components/ui";
import { MoveDestinationList } from "@/components/workspace/MoveDestinationList";
import { SyncDeleteDialog } from "@/components/workspace/SyncDeleteDialog";
import { OtherFilesDeleteDialog } from "@/components/workspace/OtherFilesDeleteDialog";
import { buildWorkspaceTree, collectOtherFiles } from "@/lib/fs/fileSystemAccess";
import { fileNameProblem } from "@/lib/fileName";
import { isRouteFor } from "@/lib/noteRoute";
import { goToActiveTab } from "@/lib/closeDeletedTabs";

interface FolderContextMenuProps {
  workspaceId: string;
  path: string;
  name: string;
  position: { x: number; y: number };
  onClose: () => void;
  onRequestCreateFolder: () => void;
}

export function FolderContextMenu({
  workspaceId,
  path,
  name,
  position,
  onClose,
  onRequestCreateFolder,
}: FolderContextMenuProps) {
  const router = useRouter();
  const pathname = usePathname();
  // Open notes live at /note/<id>, canvases at /canvas/<id>.
  const routeBase = pathname?.startsWith("/canvas/") ? "/canvas" : "/note";
  const openNewFileDialog = useUIStore((s) => s.openNewFileDialog);
  const moveFolder = useWorkspaceStore((s) => s.moveFolder);
  const deleteFolder = useWorkspaceStore((s) => s.deleteFolder);
  const toggleFolderFavorite = useWorkspaceStore((s) => s.toggleFolderFavorite);
  const isFavorite = useWorkspaceStore((s) =>
    s.workspaces.find((w) => w.id === workspaceId)?.favoriteFolders.includes(path) ?? false
  );
  const isLoggedIn = useAuthStore((s) => s.status === "signed-in");
  const synced = useSyncStore((s) => s.isSynced(workspaceId, path));
  const syncStatus = useSyncStore((s) => s.statusFor(workspaceId, path));
  const quotaMessage = useSyncStore((s) => s.quotaMessage);

  const [showMoveList, setShowMoveList] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [confirmingUnsync, setConfirmingUnsync] = useState(false);
  const [syncDeleteOpen, setSyncDeleteOpen] = useState(false);
  /** Waiting for a yes: the files Z-Note can't open, and what deleting means here. */
  const [otherFilesWarning, setOtherFilesWarning] = useState<{ paths: string[]; confirm: () => Promise<void> } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [busy, setBusy] = useState(false);

  async function handleMove(targetWorkspaceId: string, targetFolderPath: string) {
    // If the note currently on screen lives under this folder, follow it
    // to its new id/URL after the move (renameTabId already updated the
    // active tab in place by the time this resolves).
    const activeIdBefore = useTabsStore.getState().activeTabByPane.primary;
    const wasActiveRoute = activeIdBefore && isRouteFor(pathname, routeBase, activeIdBefore);
    const wasSynced = synced;
    const newPath = await moveFolder({ workspaceId, path }, targetWorkspaceId, targetFolderPath);
    if (wasSynced && newPath) resyncAfterMove(workspaceId, path, targetWorkspaceId, newPath, true);
    if (wasActiveRoute) {
      const activeIdAfter = useTabsStore.getState().activeTabByPane.primary;
      if (activeIdAfter && activeIdAfter !== activeIdBefore) {
        router.replace(`${routeBase}/${encodeURIComponent(activeIdAfter)}`);
      }
    }
    onClose();
  }

  /** Renames the folder in place (same parent). The browser has no folder
   *  rename, so this goes through the same copy-then-remove path as Move;
   *  a synced folder's cloud copy is renamed in place, keeping its shares. */
  async function commitRename(trimmed: string) {
    const problem = fileNameProblem(trimmed);
    if (problem) return problem;
    setRenaming(false);
    setBusy(true);
    const activeIdBefore = useTabsStore.getState().activeTabByPane.primary;
    const wasActiveRoute = activeIdBefore && isRouteFor(pathname, routeBase, activeIdBefore);
    const wasSynced = synced;
    const parentPath = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    try {
      const newPath = await moveFolder({ workspaceId, path }, workspaceId, parentPath, trimmed);
      if (wasSynced && newPath) await resyncAfterMove(workspaceId, path, workspaceId, newPath, true);
      if (wasActiveRoute) {
        const activeIdAfter = useTabsStore.getState().activeTabByPane.primary;
        if (activeIdAfter && activeIdAfter !== activeIdBefore) router.replace(`${routeBase}/${encodeURIComponent(activeIdAfter)}`);
      }
    } finally {
      setBusy(false);
      onClose();
    }
  }

  function handleToggleSync() {
    if (!isLoggedIn) return;
    if (synced && !confirmingUnsync) {
      setConfirmingUnsync(true);
      return;
    }
    setConfirmingUnsync(false);
    if (synced) useSyncStore.getState().unsync(workspaceId, path, true, { deleteCloud: true });
    else useSyncStore.getState().syncFolder(workspaceId, path);
  }

  /** Files in this folder that Z-Note can't open, read from the disk now:
   *  the sidebar may be behind what was added outside Z-Note. */
  async function otherFilesInside(): Promise<string[]> {
    const handle = useWorkspaceStore.getState().workspaces.find((w) => w.id === workspaceId)?.folderHandles[path];
    if (!handle) return [];
    try {
      return collectOtherFiles(await buildWorkspaceTree(handle, path));
    } catch {
      return []; // can't be read: the normal delete confirm still applies
    }
  }

  async function deleteLocalFolder() {
    const activeIdBefore = useTabsStore.getState().activeTabByPane.primary;
    const wasActiveRoute = activeIdBefore && isRouteFor(pathname, routeBase, activeIdBefore);
    await deleteFolder(workspaceId, path);
    if (wasActiveRoute) goToActiveTab(router.push);
  }

  async function handleDelete() {
    if (synced) {
      setSyncDeleteOpen(true);
      return;
    }
    if (!confirmingDelete) {
      const paths = await otherFilesInside();
      if (paths.length > 0) setOtherFilesWarning({ paths, confirm: deleteLocalFolder });
      else setConfirmingDelete(true);
      return;
    }
    await deleteLocalFolder();
    onClose();
  }

  async function handleSyncDelete(target: "local" | "cloud" | "both") {
    setSyncDeleteOpen(false);
    setBusy(true);
    const run = async () => {
      if (target !== "local") await useSyncStore.getState().unsync(workspaceId, path, true, { deleteCloud: true });
      if (target !== "cloud") await deleteLocalFolder();
    };
    const paths = target === "cloud" ? [] : await otherFilesInside();
    if (paths.length > 0) {
      setOtherFilesWarning({ paths, confirm: run });
      return;
    }
    await run();
    onClose();
  }

  // One thing at a time: a question about deleting takes the menu's place.
  if (syncDeleteOpen) return <SyncDeleteDialog open name={name} onClose={onClose} onDelete={handleSyncDelete} />;
  if (otherFilesWarning) {
    return (
      <OtherFilesDeleteDialog
        name={name}
        paths={otherFilesWarning.paths}
        onClose={onClose}
        onConfirm={async () => {
          const { confirm } = otherFilesWarning;
          setBusy(true);
          setOtherFilesWarning(null);
          await confirm();
          onClose();
        }}
      />
    );
  }

  return (
    <Menu position={position} onClose={onClose} className="w-56">
      <p className="px-3 pb-1 text-[11px] text-graphite dark:text-graphiteDark truncate">{name}</p>

      <MenuItem
        icon={Star}
        iconClassName={isFavorite ? "fill-current text-accent dark:text-accentDark" : ""}
        onClick={() => {
          toggleFolderFavorite(workspaceId, path);
          onClose();
        }}
      >
        {isFavorite ? "Remove from Favorites" : "Add to Favorites"}
      </MenuItem>
      <MenuItem
        icon={Plus}
        onClick={() => {
          openNewFileDialog({ kind: "local", workspaceId, folderPath: path });
          onClose();
        }}
      >
        New file
      </MenuItem>
      <MenuItem
        icon={FolderPlus}
        onClick={() => {
          onRequestCreateFolder();
          onClose();
        }}
      >
        New folder
      </MenuItem>

      <MenuSeparator />
      {renaming ? (
        <MenuRename name={name} label="New folder name" onSubmit={commitRename} onCancel={() => setRenaming(false)} />
      ) : (
        <MenuItem icon={Pencil} onClick={() => setRenaming(true)} disabled={busy}>
          {busy ? "Working…" : "Rename"}
        </MenuItem>
      )}

      <MenuItem icon={FolderInput} aria-expanded={showMoveList} onClick={() => setShowMoveList((v) => !v)} disabled={busy}>
        Move to…
      </MenuItem>
      {showMoveList && <MoveDestinationList excludeWorkspaceId={workspaceId} excludePath={path} onSelect={handleMove} />}

      <MenuItem
        icon={synced ? Cloud : CloudUpload}
        iconClassName={synced ? "text-accent dark:text-accentDark" : ""}
        warn={syncStatus === "quota-exceeded"}
        danger={confirmingUnsync}
        onBlur={() => setConfirmingUnsync(false)}
        onClick={handleToggleSync}
        disabled={!isLoggedIn || busy}
        data-tip={!isLoggedIn ? "Log in to sync to the cloud" : syncStatus === "quota-exceeded" ? quotaMessage ?? undefined : undefined}
      >
        {confirmingUnsync
          ? "Click again to stop syncing"
          : synced
            ? syncStatus === "syncing"
              ? "Syncing…"
              : "Synced to cloud"
            : syncStatus === "quota-exceeded"
              ? "Cloud storage full"
              : "Sync to cloud"}
      </MenuItem>
      {confirmingUnsync && <MenuNote>The cloud copy is removed. The folder on this computer stays.</MenuNote>}

      <MenuItem
        icon={UserPlus}
        onClick={() => {
          useUIStore.getState().openShare({ kind: "folder", workspaceId, path });
          onClose();
        }}
        disabled={!isLoggedIn}
        data-tip={!isLoggedIn ? "Log in to share" : undefined}
      >
        Share…
      </MenuItem>

      <MenuItem
        icon={Trash2}
        danger={confirmingDelete}
        onClick={() => void handleDelete()}
        onBlur={() => setConfirmingDelete(false)}
        disabled={busy}
      >
        {confirmingDelete ? "Click again to delete folder" : "Delete folder"}
      </MenuItem>
      {confirmingDelete && <MenuNote>You can restore it from the Trash for 30 days.</MenuNote>}
    </Menu>
  );
}
