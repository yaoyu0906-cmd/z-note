"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Cloud, Ellipsis, Folder, FolderInput, FolderOpen, FolderPlus, Plus, RefreshCw, X } from "lucide-react";
import { Fold, Menu, MenuItem, MenuSeparator, useMenu } from "@/components/ui";
import { FileContextMenu } from "@/components/workspace/FileContextMenu";
import { FileRow } from "@/components/workspace/FileRow";
import { FolderContextMenu } from "@/components/workspace/FolderContextMenu";
import { OtherFiles } from "@/components/workspace/OtherFiles";
import { NewFolderRow, RowAction, TreeHint, TreeRow } from "@/components/workspace/TreeRow";
import { DRAG_MIME, readDragItem, type DragItem } from "@/components/workspace/dragItem";
import { isBrowserNote } from "@/lib/fs/browserNotes";
import { collectOtherFiles, type TreeNode } from "@/lib/fs/fileSystemAccess";
import { saveBrowserNoteToFolder } from "@/lib/saveToFolder";
import { computeIsSynced, resyncAfterMove, useSyncStore } from "@/lib/store/useSyncStore";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { useUIStore } from "@/lib/store/useUIStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { noteHref, useActiveNoteId } from "@/lib/useOpenNote";
import type { NewFilePlace } from "@/lib/newFilePlace";
import type { Note } from "@/lib/types/note";

/** On files and folders that also have a copy in the cloud. */
export function SyncedBadge() {
  return (
    <span data-tip="Also in the cloud" className="text-accent dark:text-accentDark">
      <Cloud size={12} aria-label="Also in the cloud" />
    </span>
  );
}

/**
 * One workspace in the Local tab: its folders and files as they are on
 * disk, naming a new folder in place, and moving things by dragging
 * (within or across workspaces).
 */
export function FileTree({ workspaceId, place }: { workspaceId: string; place: NewFilePlace }) {
  const router = useRouter();
  const activeId = useActiveNoteId();
  const notes = useWorkspaceStore((s) => s.notes);
  const workspace = useWorkspaceStore((s) => s.workspaces.find((w) => w.id === workspaceId));
  const { setFolderOpen, revealFolder, createFolder, moveNote, moveFolder, refreshWorkspace, changeWorkspaceFolder, removeWorkspace } =
    useWorkspaceStore.getState();
  const { openNewFileDialog, rememberPlace, setNamingFolderIn } = useUIStore.getState();
  const namingIn = useUIStore((s) => s.namingFolderIn);
  const syncedEntries = useSyncStore((s) => s.syncedEntries);
  const fileMenu = useMenu<Note>();
  const folderMenu = useMenu<{ path: string; name: string }>();
  const [dropPath, setDropPath] = useState<string | null>(null);

  const folderTree = workspace?.folderTree;
  const otherFiles = useMemo(() => (folderTree ? collectOtherFiles(folderTree) : []), [folderTree]);
  const notesByPath = useMemo(
    () => new Map(notes.filter((n) => n.workspaceId === workspaceId).map((n) => [n.path, n])),
    [notes, workspaceId]
  );
  if (!workspace) return null;

  const isOpen = (path: string) => workspace.expandedFolders[path] ?? path === "";
  const isTarget = (path: string) => place.kind === "local" && place.workspaceId === workspaceId && place.folderPath === path;
  const here = (folderPath: string): NewFilePlace => ({ kind: "local", workspaceId, folderPath });

  function pressFolder(path: string) {
    setFolderOpen(workspaceId, path, !isOpen(path));
    rememberPlace(here(path));
  }

  function nameFolderIn(path: string) {
    revealFolder(workspaceId, path);
    setNamingFolderIn(here(path));
  }

  function newFolderRow(path: string, depth: number) {
    if (namingIn?.kind !== "local" || namingIn.workspaceId !== workspaceId || namingIn.folderPath !== path) return null;
    return (
      <NewFolderRow
        depth={depth}
        onCancel={() => setNamingFolderIn(null)}
        onSubmit={async (name) => {
          setNamingFolderIn(null);
          await createFolder(workspaceId, path, name);
          rememberPlace(here(path ? `${path}/${name}` : name));
        }}
      />
    );
  }

  async function handleDrop(targetPath: string, item: DragItem) {
    if (item.kind === "file") {
      const before = useWorkspaceStore.getState().notes.find((n) => n.id === item.noteId);
      if (before && isBrowserNote(before)) {
        await saveBrowserNoteToFolder(before.id, workspaceId, targetPath);
        return;
      }
      const wasSynced = !!before?.workspaceId && useSyncStore.getState().isSynced(before.workspaceId, before.path);
      await moveNote(item.noteId, workspaceId, targetPath);
      // Same as "Move to…": keep the cloud copy (and its shares) in step.
      if (before?.workspaceId && wasSynced) {
        const fileName = before.path.split("/").pop()!;
        resyncAfterMove(before.workspaceId, before.path, workspaceId, targetPath ? `${targetPath}/${fileName}` : fileName, false);
      }
      if (activeId === item.noteId) followActiveTab(item.noteId);
    } else {
      const activeBefore = useTabsStore.getState().activeTabByPane.primary;
      const wasSynced = useSyncStore.getState().isSynced(item.workspaceId, item.path);
      const newPath = await moveFolder({ workspaceId: item.workspaceId, path: item.path }, workspaceId, targetPath);
      if (wasSynced && newPath) resyncAfterMove(item.workspaceId, item.path, workspaceId, newPath, true);
      if (activeBefore && activeId === activeBefore) followActiveTab(activeBefore);
    }
  }

  /** The note on screen moved: its tab already has the new id, so the page
   *  goes to that address too. */
  function followActiveTab(oldId: string) {
    const tabs = useTabsStore.getState();
    const tab = tabs.tabs.find((t) => t.id === tabs.activeTabByPane.primary);
    if (tab && tab.id !== oldId) router.replace(noteHref(tab.id, tab.type));
  }

  /** Makes a row somewhere things can be dropped. */
  const dropTarget = (path: string) => ({
    dropping: dropPath === path,
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "move";
      if (dropPath !== path) setDropPath(path);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDropPath(null);
      const item = readDragItem(e);
      if (item) void handleDrop(path, item);
    },
  });

  function rows(nodes: TreeNode[], depth: number) {
    return nodes.map((node) => {
      if (node.kind === "folder") {
        const open = isOpen(node.path);
        return (
          <div key={node.path}>
            <TreeRow
              depth={depth}
              label={node.name}
              icon={open ? FolderOpen : Folder}
              open={open}
              target={isTarget(node.path)}
              held={folderMenu.menu?.data.path === node.path}
              onPress={() => pressFolder(node.path)}
              draggable
              onDragStart={(e) => {
                e.stopPropagation();
                e.dataTransfer.setData(DRAG_MIME, JSON.stringify({ kind: "folder", workspaceId, path: node.path }));
                e.dataTransfer.effectAllowed = "move";
              }}
              onContextMenu={(e) => folderMenu.openAt(e, { path: node.path, name: node.name })}
              {...dropTarget(node.path)}
              badge={computeIsSynced(syncedEntries, workspaceId, node.path) && <SyncedBadge />}
              actions={
                <>
                  <RowAction label="New file here" icon={Plus} onClick={() => openNewFileDialog(here(node.path))} />
                  <RowAction label="More" icon={Ellipsis} onClick={(e) => folderMenu.openFrom(e, { path: node.path, name: node.name })} />
                </>
              }
            />
            <Fold open={open}>
              {newFolderRow(node.path, depth + 1)}
              {rows(node.children, depth + 1)}
              {node.children.length === 0 && <TreeHint depth={depth + 1}>Empty</TreeHint>}
            </Fold>
          </div>
        );
      }
      const note = notesByPath.get(node.path);
      return (
        note && (
          <FileRow
            key={node.path}
            note={note}
            depth={depth}
            held={fileMenu.menu?.data.id === note.id}
            onMenu={{ at: fileMenu.openAt, from: fileMenu.openFrom }}
            badge={computeIsSynced(syncedEntries, workspaceId, node.path) && <SyncedBadge />}
            onDragStart={(e) => {
              e.dataTransfer.setData(DRAG_MIME, JSON.stringify({ kind: "file", noteId: note.id }));
              e.dataTransfer.effectAllowed = "move";
            }}
          />
        )
      );
    });
  }

  const root = dropTarget("");
  const openMenu = folderMenu.menu;
  return (
    <div
      onDragOver={root.onDragOver}
      onDrop={root.onDrop}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDropPath(null)}
      onDragEnd={() => setDropPath(null)}
    >
      <TreeRow
        depth={0}
        kind="root"
        label={workspace.name}
        open={isOpen("")}
        target={isTarget("")}
        dropping={root.dropping}
        held={openMenu?.data.path === ""}
        onPress={() => pressFolder("")}
        onContextMenu={(e) => folderMenu.openAt(e, { path: "", name: workspace.name })}
        actions={
          <>
            <RowAction label="New file here" icon={Plus} onClick={() => openNewFileDialog(here(""))} />
            <RowAction label="More" icon={Ellipsis} onClick={(e) => folderMenu.openFrom(e, { path: "", name: workspace.name })} />
          </>
        }
      />
      <Fold open={isOpen("")}>
        {newFolderRow("", 1)}
        {folderTree && rows(folderTree.children, 1)}
        {folderTree && !folderTree.children.some((c) => c.kind === "folder" || notesByPath.has(c.path)) && (
          <TreeHint depth={1}>{otherFiles.length > 0 ? "No notes here yet." : "Empty. New files you make go here."}</TreeHint>
        )}
        {otherFiles.length > 0 && <OtherFiles workspaceId={workspaceId} paths={otherFiles} />}
      </Fold>

      {fileMenu.menu && <FileContextMenu note={fileMenu.menu.data} position={fileMenu.menu} onClose={fileMenu.close} />}
      {openMenu && openMenu.data.path !== "" && (
        <FolderContextMenu
          workspaceId={workspaceId}
          path={openMenu.data.path}
          name={openMenu.data.name}
          position={openMenu}
          onClose={folderMenu.close}
          onRequestCreateFolder={() => nameFolderIn(openMenu.data.path)}
        />
      )}
      {openMenu && openMenu.data.path === "" && (
        <Menu position={openMenu} onClose={folderMenu.close}>
          {(
            [
              [Plus, "New file", () => openNewFileDialog(here(""))],
              [FolderPlus, "New folder", () => nameFolderIn("")],
              [RefreshCw, "Refresh", () => void refreshWorkspace(workspaceId)],
              null,
              [FolderInput, "Change folder…", () => void changeWorkspaceFolder(workspaceId)],
              [X, "Close folder", () => void removeWorkspace(workspaceId)],
            ] as const
          ).map((entry, i) =>
            entry ? (
              <MenuItem
                key={entry[1]}
                icon={entry[0]}
                onClick={() => {
                  folderMenu.close();
                  entry[2]();
                }}
              >
                {entry[1]}
              </MenuItem>
            ) : (
              <MenuSeparator key={i} />
            )
          )}
        </Menu>
      )}
    </div>
  );
}
