"use client";

import { useFitOnScreen } from "@/lib/useFitOnScreen";
import { useEffect, useRef, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { FilePlus, FolderPlus, FolderInput, Trash2, Star, Cloud, CloudOff, UserPlus, Pencil, Check, X as XIcon } from "lucide-react";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { useUIStore } from "@/lib/store/useUIStore";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useSyncStore, resyncAfterMove } from "@/lib/store/useSyncStore";
import { MoveDestinationList } from "@/components/workspace/MoveDestinationList";
import { SyncDeleteDialog } from "@/components/workspace/SyncDeleteDialog";
import { OtherFilesDeleteDialog } from "@/components/workspace/OtherFilesDeleteDialog";
import { buildWorkspaceTree, collectOtherFiles } from "@/lib/fs/fileSystemAccess";
import { fileNameProblem } from "@/lib/fileName";
import { isRouteFor } from "@/lib/noteRoute";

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
  const [syncDeleteOpen, setSyncDeleteOpen] = useState(false);
  /** Waiting for a yes: the files Z-Note can't open, and what deleting means here. */
  const [otherFilesWarning, setOtherFilesWarning] = useState<{ paths: string[]; confirm: () => Promise<void> } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState(name);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const fitStyle = useFitOnScreen(menuRef, position);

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
  async function commitRename() {
    const trimmed = renameValue.trim();
    if (trimmed === name) {
      setRenaming(false);
      return;
    }
    const problem = fileNameProblem(trimmed);
    if (problem) {
      setRenameError(problem);
      return;
    }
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
    if (wasActiveRoute) router.push("/");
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

  return (
    <div
      ref={menuRef}
      style={fitStyle}
      className="fixed z-50 w-56 rounded-md border border-line dark:border-lineDark bg-white dark:bg-surfaceDark shadow-lg py-1.5"
    >
      <p className="px-3 pb-1 text-[11px] uppercase tracking-wide text-graphite dark:text-graphiteDark truncate">
        {name}
      </p>

      <button
        onClick={() => {
          toggleFolderFavorite(workspaceId, path);
          onClose();
        }}
        className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left text-ink dark:text-inkDark hover:bg-accentSoft dark:hover:bg-accentSoftDark"
      >
        <Star size={14} className={`shrink-0 ${isFavorite ? "fill-current text-accent dark:text-accentDark" : ""}`} />
        {isFavorite ? "Remove from Favorites" : "Add to Favorites"}
      </button>

      <button
        onClick={() => {
          openNewFileDialog({ workspaceId, folderPath: path });
          onClose();
        }}
        className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left text-ink dark:text-inkDark hover:bg-accentSoft dark:hover:bg-accentSoftDark"
      >
        <FilePlus size={14} className="shrink-0" />
        New file
      </button>
      <button
        onClick={() => {
          onRequestCreateFolder();
          onClose();
        }}
        className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left text-ink dark:text-inkDark hover:bg-accentSoft dark:hover:bg-accentSoftDark"
      >
        <FolderPlus size={14} className="shrink-0" />
        New folder
      </button>

      <div className="border-t border-line dark:border-lineDark pt-1 mt-1">
        {renaming ? (
          <div className="px-2 py-1">
          <div className="flex items-center gap-1">
            <input
              autoFocus
              value={renameValue}
              onChange={(e) => {
                setRenameValue(e.target.value);
                setRenameError(null);
              }}
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={(e) => {
                if (e.key === "Enter") void commitRename();
                if (e.key === "Escape") {
                  e.stopPropagation();
                  setRenaming(false);
                }
              }}
              aria-label="New folder name"
              className="flex-1 min-w-0 text-sm bg-transparent border-b border-line dark:border-lineDark outline-none text-ink dark:text-inkDark"
            />
            <button onClick={() => void commitRename()} aria-label="Rename" className="text-accent dark:text-accentDark shrink-0">
              <Check size={14} />
            </button>
            <button onClick={() => setRenaming(false)} aria-label="Cancel" className="text-graphite dark:text-graphiteDark shrink-0">
              <XIcon size={14} />
            </button>
          </div>
          {renameError && <p className="pt-1 text-xs text-red-600 dark:text-red-400">{renameError}</p>}
          </div>
        ) : (
          <button
            onClick={() => setRenaming(true)}
            disabled={busy}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left text-ink dark:text-inkDark hover:bg-accentSoft dark:hover:bg-accentSoftDark disabled:opacity-40"
          >
            <Pencil size={14} className="shrink-0" />
            {busy ? "Renaming…" : "Rename"}
          </button>
        )}

        <button
          onClick={() => setShowMoveList((v) => !v)}
          className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left text-ink dark:text-inkDark hover:bg-accentSoft dark:hover:bg-accentSoftDark"
        >
          <FolderInput size={14} className="shrink-0" />
          Move to…
        </button>
        {showMoveList && (
          <MoveDestinationList excludeWorkspaceId={workspaceId} excludePath={path} onSelect={handleMove} />
        )}

        <button
          onClick={handleToggleSync}
          disabled={!isLoggedIn}
          title={!isLoggedIn ? "Log in to sync to the cloud" : syncStatus === "quota-exceeded" ? quotaMessage ?? undefined : undefined}
          className={`w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left hover:bg-accentSoft dark:hover:bg-accentSoftDark disabled:opacity-40 disabled:hover:bg-transparent ${
            syncStatus === "quota-exceeded" ? "text-red-600 dark:text-red-400" : "text-ink dark:text-inkDark"
          }`}
        >
          {synced ? <Cloud size={14} className="shrink-0 text-accent dark:text-accentDark" /> : <CloudOff size={14} className="shrink-0" />}
          {synced
            ? syncStatus === "syncing"
              ? "Syncing…"
              : "Synced to Cloud"
            : syncStatus === "quota-exceeded"
              ? "Cloud storage full"
              : "Sync to Cloud"}
        </button>

        <button
          onClick={() => {
            useUIStore.getState().openShare({ kind: "folder", workspaceId, path });
            onClose();
          }}
          disabled={!isLoggedIn}
          title={!isLoggedIn ? "Log in to share" : undefined}
          className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left text-ink dark:text-inkDark hover:bg-accentSoft dark:hover:bg-accentSoftDark disabled:opacity-40 disabled:hover:bg-transparent"
        >
          <UserPlus size={14} className="shrink-0" />
          Share…
        </button>

        <button
          onClick={handleDelete}
          onBlur={() => setConfirmingDelete(false)}
          className={`w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left ${
            confirmingDelete
              ? "text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40"
              : "text-ink dark:text-inkDark hover:bg-accentSoft dark:hover:bg-accentSoftDark"
          }`}
        >
          <Trash2 size={14} className="shrink-0" />
          {confirmingDelete ? "Click again to delete folder" : "Delete folder"}
        </button>
        {confirmingDelete && (
          <p className="px-3 pb-1.5 text-xs text-graphite dark:text-graphiteDark">
            You can restore it from the Trash for 30 days.
          </p>
        )}
      </div>

      <SyncDeleteDialog
        open={syncDeleteOpen}
        name={name}
        onClose={() => setSyncDeleteOpen(false)}
        onDelete={handleSyncDelete}
      />
      {otherFilesWarning && (
        <OtherFilesDeleteDialog
          name={name}
          paths={otherFilesWarning.paths}
          onClose={onClose}
          onConfirm={async () => {
            const { confirm } = otherFilesWarning;
            setOtherFilesWarning(null);
            await confirm();
            onClose();
          }}
        />
      )}
    </div>
  );
}
