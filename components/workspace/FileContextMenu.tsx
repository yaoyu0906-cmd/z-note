"use client";

import { useFitOnScreen } from "@/lib/useFitOnScreen";
import { useEffect, useRef, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { Check, Plus, Pencil, FolderInput, Trash2, Star, Cloud, CloudOff, UserPlus } from "lucide-react";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { useUIStore } from "@/lib/store/useUIStore";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useSyncStore, resyncAfterMove } from "@/lib/store/useSyncStore";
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
  const [syncDeleteOpen, setSyncDeleteOpen] = useState(false);
  const [renamingFile, setRenamingFile] = useState(false);
  const fileBaseName = (note.path.split("/").pop() ?? note.path).replace(/\.[^.]+$/, "");
  const [fileNameValue, setFileNameValue] = useState(fileBaseName);
  const [renameError, setRenameError] = useState<string | null>(null);
  const renameFile = useRenameNote();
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
    if (renameValue.trim()) renameTag(tagId, renameValue.trim());
    setRenamingTagId(null);
  }

  /** Renames the file itself (same folder, same type). Never overwrites:
   *  a taken name becomes "name (2)", as everywhere else. */
  async function commitFileRename() {
    const typed = fileNameValue.trim();
    if (typed === fileBaseName) {
      setRenamingFile(false);
      return;
    }
    const problem = fileNameProblem(typed);
    if (problem) {
      setRenameError(problem);
      return;
    }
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
    <div
      ref={menuRef}
      style={fitStyle}
      className="fixed z-50 w-56 rounded-md border border-line dark:border-lineDark bg-white dark:bg-surfaceDark shadow-lg py-1.5"
    >
      <button
        onClick={() => {
          toggleFavorite(note.id);
          onClose();
        }}
        className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left text-ink dark:text-inkDark hover:bg-accentSoft dark:hover:bg-accentSoftDark"
      >
        <Star size={14} className={`shrink-0 ${note.isFavorite ? "fill-current text-accent dark:text-accentDark" : ""}`} />
        {note.isFavorite ? "Remove from Favorites" : "Add to Favorites"}
      </button>

      <p className="px-3 pb-1 pt-1.5 text-[11px] uppercase tracking-wide text-graphite dark:text-graphiteDark border-t border-line dark:border-lineDark">
        Tags
      </p>
      <div className="max-h-48 overflow-y-auto zn-scroll">
        {tags.map((tag) => (
          <div
            key={tag.id}
            className="group flex items-center gap-1.5 px-3 py-1.5 hover:bg-accentSoft dark:hover:bg-accentSoftDark"
          >
            <button
              onClick={() => toggleTag(tag.id)}
              className="flex items-center gap-2 flex-1 text-left text-sm text-ink dark:text-inkDark min-w-0"
            >
              <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: tag.color }} />
              {renamingTagId === tag.id ? (
                <input
                  autoFocus
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onBlur={() => commitRename(tag.id)}
                  onKeyDown={(e) => e.key === "Enter" && commitRename(tag.id)}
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
                setRenamingTagId(tag.id);
                setRenameValue(tag.label);
              }}
              aria-label={`Rename ${tag.label}`}
              className="opacity-0 group-hover:opacity-100 text-graphite dark:text-graphiteDark hover:text-ink dark:hover:text-inkDark shrink-0"
            >
              <Pencil size={12} />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setColorPickerTagId(tag.id);
              }}
              aria-label={`Recolor ${tag.label}`}
              className="opacity-0 group-hover:opacity-100 shrink-0"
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
        <div className="border-t border-line dark:border-lineDark pt-1 mt-1">
          {renamingFile ? (
            <div className="px-3 py-1">
              <div className="flex items-center gap-1">
                <input
                  autoFocus
                  aria-label="New file name"
                  value={fileNameValue}
                  onChange={(e) => {
                    setFileNameValue(e.target.value);
                    setRenameError(null);
                  }}
                  onFocus={(e) => e.currentTarget.select()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void commitFileRename();
                    if (e.key === "Escape") setRenamingFile(false);
                  }}
                  className="flex-1 min-w-0 text-sm bg-transparent border-b border-accent dark:border-accentDark outline-none text-ink dark:text-inkDark"
                />
                <button onClick={() => void commitFileRename()} aria-label="Rename" className="text-accent dark:text-accentDark shrink-0">
                  <Check size={14} />
                </button>
              </div>
              {renameError && <p className="pt-1 text-xs text-red-600 dark:text-red-400">{renameError}</p>}
            </div>
          ) : (
            <button
              onClick={() => {
                setFileNameValue(fileBaseName);
                setRenamingFile(true);
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left text-ink dark:text-inkDark hover:bg-accentSoft dark:hover:bg-accentSoftDark"
            >
              <Pencil size={14} className="shrink-0" />
              Rename
            </button>
          )}

          <button
            onClick={() => setShowMoveList((v) => !v)}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left text-ink dark:text-inkDark hover:bg-accentSoft dark:hover:bg-accentSoftDark"
          >
            <FolderInput size={14} className="shrink-0" />
            Move to…
          </button>
          {showMoveList && <MoveDestinationList onSelect={handleMove} />}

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
              useUIStore.getState().openShare({ kind: "note", note });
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
            {confirmingDelete ? "Click again to delete" : "Delete"}
          </button>
          {confirmingDelete && (
            <p className="px-3 pb-1.5 text-xs text-graphite dark:text-graphiteDark">
              You can restore it from the Trash for 30 days.
            </p>
          )}
        </div>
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

    </div>
  );
}
