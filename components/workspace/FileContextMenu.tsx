"use client";

import { useRef, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { Check, Plus, Pencil, FolderInput, Trash2, Star, Cloud, CloudUpload, UserPlus } from "lucide-react";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { useUIStore } from "@/lib/store/useUIStore";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useSyncStore, resyncAfterMove } from "@/lib/store/useSyncStore";
import { Menu, MenuItem, MenuNote, MenuRename, MenuSeparator } from "@/components/ui";
import { ColorPicker } from "@/components/editor/ColorPicker";
import { MoveDestinationList } from "@/components/workspace/MoveDestinationList";
import { SyncDeleteDialog } from "@/components/workspace/SyncDeleteDialog";
import { CATPPUCCIN_MOCHA_COLORS } from "@/lib/editor/catppuccinMocha";
import type { Note } from "@/lib/types/note";
import { useRenameNote } from "@/lib/useRenameNote";
import { fileNameProblem } from "@/lib/fileName";
import { isRouteFor } from "@/lib/noteRoute";

interface FileContextMenuProps {
  note: Note;
  position: { x: number; y: number };
  onClose: () => void;
}

export function FileContextMenu({ note, position, onClose }: FileContextMenuProps) {
  const router = useRouter();
  const pathname = usePathname();
  // Open notes live at /note/<id>, canvases at /canvas/<id>.
  const routeBase = note.type === "canvas" ? "/canvas" : "/note";
  const allTags = useWorkspaceStore((s) => s.tags);
  const tags = allTags.filter((t) => t.workspaceId === note.workspaceId);
  const assignTag = useWorkspaceStore((s) => s.assignTag);
  const unassignTag = useWorkspaceStore((s) => s.unassignTag);
  const createTag = useWorkspaceStore((s) => s.createTag);
  const renameTag = useWorkspaceStore((s) => s.renameTag);
  const recolorTag = useWorkspaceStore((s) => s.recolorTag);
  const moveNote = useWorkspaceStore((s) => s.moveNote);
  const deleteNote = useWorkspaceStore((s) => s.deleteNote);
  const toggleFavorite = useWorkspaceStore((s) => s.toggleFavorite);
  const isLoggedIn = useAuthStore((s) => s.status === "signed-in");
  const synced = useSyncStore((s) => (note.workspaceId ? s.isSynced(note.workspaceId, note.path) : false));
  const syncStatus = useSyncStore((s) => (note.workspaceId ? s.statusFor(note.workspaceId, note.path) : "idle"));
  const quotaMessage = useSyncStore((s) => s.quotaMessage);

  const [newTagLabel, setNewTagLabel] = useState("");
  const [renamingTagId, setRenamingTagId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [colorPickerTagId, setColorPickerTagId] = useState<string | null>(null);
  const [showMoveList, setShowMoveList] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [confirmingUnsync, setConfirmingUnsync] = useState(false);
  const [syncDeleteOpen, setSyncDeleteOpen] = useState(false);
  const [renamingFile, setRenamingFile] = useState(false);
  const fileBaseName = (note.path.split("/").pop() ?? note.path).replace(/\.[^.]+$/, "");
  const renameFile = useRenameNote();
  /** Escape leaves a tag's rename box without saving; losing the focus as
   *  the box goes away must not save it after all. */
  const tagRenameCancelled = useRef(false);

  function toggleTag(tagId: string) {
    if (note.tagIds.includes(tagId)) unassignTag(note.id, tagId);
    else assignTag(note.id, tagId);
  }

  function submitNewTag() {
    if (!newTagLabel.trim()) return;
    const color = CATPPUCCIN_MOCHA_COLORS[tags.length % CATPPUCCIN_MOCHA_COLORS.length].hex;
    const id = createTag(newTagLabel.trim(), color, note.workspaceId);
    assignTag(note.id, id);
    setNewTagLabel("");
  }

  function commitRename(tagId: string) {
    if (tagRenameCancelled.current) return;
    if (renameValue.trim()) renameTag(tagId, renameValue.trim());
    setRenamingTagId(null);
  }

  /** Renames the file itself (same folder, same type). Never overwrites:
   *  a taken name becomes "name (2)", as everywhere else. */
  async function commitFileRename(typed: string) {
    const problem = fileNameProblem(typed);
    if (problem) return problem;
    const ext = /\.[^./]+$/.exec(note.path)?.[0] ?? "";
    const folder = note.path.includes("/") ? note.path.slice(0, note.path.lastIndexOf("/")) : "";
    const newPath = folder ? `${folder}/${typed}${ext}` : `${typed}${ext}`;
    await renameFile(note.id, { path: newPath, title: typed });
    onClose();
  }

  /** After the open note goes away, show whichever tab is now active
   *  (or home if none), so the page and the highlighted tab agree. */
  function leaveDeletedNote() {
    const next = useTabsStore.getState().activeTabByPane.primary;
    const nextTab = next ? useTabsStore.getState().tabs.find((t) => t.id === next) : undefined;
    if (nextTab) router.push(`${nextTab.type === "canvas" ? "/canvas" : "/note"}/${encodeURIComponent(nextTab.id)}`);
    else router.push("/");
  }

  async function handleMove(workspaceId: string, folderPath: string) {
    const wasActiveRoute = isRouteFor(pathname, routeBase, note.id);
    const wasSynced = note.workspaceId ? synced : false;
    const oldWorkspaceId = note.workspaceId;
    const oldPath = note.path;
    await moveNote(note.id, workspaceId, folderPath);
    if (wasSynced && oldWorkspaceId) {
      const newPath = folderPath ? `${folderPath}/${note.path.split("/").pop()}` : note.path.split("/").pop()!;
      resyncAfterMove(oldWorkspaceId, oldPath, workspaceId, newPath, false);
    }
    if (wasActiveRoute) {
      const activeId = useTabsStore.getState().activeTabByPane.primary;
      if (activeId && activeId !== note.id) router.replace(`${routeBase}/${encodeURIComponent(activeId)}`);
    }
    onClose();
  }

  function handleToggleSync() {
    if (!note.workspaceId || !isLoggedIn) return;
    if (synced && !confirmingUnsync) {
      setConfirmingUnsync(true);
      return;
    }
    setConfirmingUnsync(false);
    if (synced) useSyncStore.getState().unsync(note.workspaceId, note.path, false, { deleteCloud: true });
    else useSyncStore.getState().syncFile(note.workspaceId, note);
  }

  async function handleDelete() {
    if (synced) {
      setSyncDeleteOpen(true);
      return;
    }
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    const wasActiveRoute = isRouteFor(pathname, routeBase, note.id);
    await deleteNote(note.id);
    if (wasActiveRoute) leaveDeletedNote();
    onClose();
  }

  async function handleSyncDelete(target: "local" | "cloud" | "both") {
    setSyncDeleteOpen(false);
    const wasActiveRoute = isRouteFor(pathname, routeBase, note.id);
    if (target === "cloud" || target === "both") {
      if (note.workspaceId) await useSyncStore.getState().unsync(note.workspaceId, note.path, false, { deleteCloud: true });
    }
    if (target === "local" || target === "both") {
      await deleteNote(note.id);
      if (wasActiveRoute) leaveDeletedNote();
    }
    onClose();
  }

  const activeColorTag = tags.find((t) => t.id === colorPickerTagId);

  // While the "delete from where?" dialog is up, the menu itself is hidden
  // so it doesn't sit behind the dialog.
  if (syncDeleteOpen) {
    return (
      <SyncDeleteDialog
        open
        name={note.title}
        onClose={() => {
          setSyncDeleteOpen(false);
          onClose();
        }}
        onDelete={handleSyncDelete}
      />
    );
  }

  return (
    <Menu position={position} onClose={onClose} className="w-56">
      <MenuItem
        icon={Star}
        iconClassName={note.isFavorite ? "fill-current text-accent dark:text-accentDark" : ""}
        onClick={() => {
          toggleFavorite(note.id);
          onClose();
        }}
      >
        {note.isFavorite ? "Remove from Favorites" : "Add to Favorites"}
      </MenuItem>

      <p className="px-3 pb-1 pt-1.5 text-[11px] text-graphite dark:text-graphiteDark border-t border-line dark:border-lineDark">
        Tags
      </p>
      <div className="max-h-48 overflow-y-auto zn-scroll">
        {tags.map((tag) => (
          <div
            key={tag.id}
            className="group flex items-center gap-1.5 px-3 py-1.5 hover:bg-accentSoft focus-within:bg-accentSoft dark:hover:bg-accentSoftDark dark:focus-within:bg-accentSoftDark"
          >
            <button
              onClick={() => toggleTag(tag.id)}
              aria-pressed={note.tagIds.includes(tag.id)}
              className="outline-none flex items-center gap-2 flex-1 text-left text-sm text-ink dark:text-inkDark min-w-0"
            >
              <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: tag.color }} />
              {renamingTagId === tag.id ? (
                <input
                  autoFocus
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onFocus={(e) => e.currentTarget.select()}
                  onBlur={() => commitRename(tag.id)}
                  data-own-escape
                  onKeyDown={(e) => {
                    // The box sits in the tag's button: Space types a
                    // space, it doesn't press the button.
                    e.stopPropagation();
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitRename(tag.id);
                    }
                    if (e.key === "Escape") {
                      const menu = e.currentTarget.closest<HTMLElement>('[role="menu"]');
                      tagRenameCancelled.current = true;
                      setRenamingTagId(null);
                      menu?.focus({ preventScroll: true });
                    }
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="flex-1 min-w-0 bg-transparent border-b border-line dark:border-lineDark outline-none text-sm text-ink dark:text-inkDark"
                />
              ) : (
                <span className="flex-1 truncate">{tag.label}</span>
              )}
              {note.tagIds.includes(tag.id) && (
                <Check size={13} className="shrink-0 text-accent dark:text-accentDark" />
              )}
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                tagRenameCancelled.current = false;
                setRenamingTagId(tag.id);
                setRenameValue(tag.label);
              }}
              aria-label={`Rename ${tag.label}`}
              data-tip="Rename"
              className="rounded outline-none opacity-0 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-accent dark:focus-visible:ring-accentDark text-graphite dark:text-graphiteDark hover:text-ink dark:hover:text-inkDark shrink-0"
            >
              <Pencil size={12} />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setColorPickerTagId(tag.id);
              }}
              aria-label={`Recolor ${tag.label}`}
              data-tip="Change color"
              className="rounded outline-none opacity-0 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-accent dark:focus-visible:ring-accentDark shrink-0"
            >
              <span
                className="block h-3 w-3 rounded-full border border-line dark:border-lineDark"
                style={{ backgroundColor: tag.color }}
              />
            </button>
          </div>
        ))}
        {tags.length === 0 && (
          <p className="px-3 py-2 text-xs text-graphite dark:text-graphiteDark">No tags yet.</p>
        )}
      </div>
      <div className="flex items-center gap-1.5 px-3 pt-1.5 mt-1 border-t border-line dark:border-lineDark">
        <input
          value={newTagLabel}
          onChange={(e) => setNewTagLabel(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submitNewTag()}
          placeholder="New tag…"
          className="flex-1 min-w-0 text-xs bg-transparent border border-line dark:border-lineDark rounded px-2 py-1 outline-none focus:border-accent dark:focus:border-accentDark text-ink dark:text-inkDark"
        />
        <button
          onClick={submitNewTag}
          aria-label="Create tag"
          className="text-graphite dark:text-graphiteDark hover:text-ink dark:hover:text-inkDark shrink-0"
        >
          <Plus size={14} />
        </button>
      </div>

      {note.hasLocalHandle && (
        <>
          <MenuSeparator />
          {renamingFile ? (
            <MenuRename name={fileBaseName} label="New file name" onSubmit={commitFileRename} onCancel={() => setRenamingFile(false)} />
          ) : (
            <MenuItem icon={Pencil} onClick={() => setRenamingFile(true)}>
              Rename
            </MenuItem>
          )}

          <MenuItem icon={FolderInput} aria-expanded={showMoveList} onClick={() => setShowMoveList((v) => !v)}>
            Move to…
          </MenuItem>
          {showMoveList && <MoveDestinationList onSelect={handleMove} />}

          <MenuItem
            icon={synced ? Cloud : CloudUpload}
            iconClassName={synced ? "text-accent dark:text-accentDark" : ""}
            warn={syncStatus === "quota-exceeded"}
            danger={confirmingUnsync}
            onBlur={() => setConfirmingUnsync(false)}
            onClick={handleToggleSync}
            disabled={!isLoggedIn}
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
          {confirmingUnsync && <MenuNote>The cloud copy is removed. The file on this computer stays.</MenuNote>}

          <MenuItem
            icon={UserPlus}
            onClick={() => {
              useUIStore.getState().openShare({ kind: "note", note });
              onClose();
            }}
            disabled={!isLoggedIn}
            data-tip={!isLoggedIn ? "Log in to share" : undefined}
          >
            Share…
          </MenuItem>

          <MenuItem icon={Trash2} danger={confirmingDelete} onClick={() => void handleDelete()} onBlur={() => setConfirmingDelete(false)}>
            {confirmingDelete ? "Click again to delete" : "Delete"}
          </MenuItem>
          {confirmingDelete && <MenuNote>You can restore it from the Trash for 30 days.</MenuNote>}
        </>
      )}

      {activeColorTag && (
        <ColorPicker
          open
          onClose={() => setColorPickerTagId(null)}
          currentColor={activeColorTag.color}
          onSelect={(hex) => recolorTag(activeColorTag.id, hex)}
          onClear={() => recolorTag(activeColorTag.id, "#89b4fa")}
        />
      )}
    </Menu>
  );
}
