import { create } from "zustand";
import { moveToLocalTrash, restoreLocalTrash } from "@/lib/localTrash";
import type { Note, Tag, NoteType } from "@/lib/types/note";
import { QUICK_NOTES_FOLDER, quickNoteBaseName } from "@/lib/capture/names";
import { ensureFile, writeUniqueFile } from "@/lib/capture/files";
import {
  pickDirectoryOrCancel,
  isFileSystemAccessSupported,
  readFile,
  writeFile,
  createFile,
  renameFile,
  getOrCreateSubdirectory,
  buildWorkspaceTree,
  flattenTreeFiles,
  collectFolderHandles,
  getOrCreateNestedDirectory,
  getUniqueName,
  inferType,
  pathDirname,
  pathBasename,
  type OpenFile,
  type TreeFolderNode,
} from "@/lib/fs/fileSystemAccess";
import { saveHandleList, getHandleList, ensurePermission } from "@/lib/fs/handleStore";
import { readWorkspaceMeta, writeWorkspaceMeta, emptyMeta, type WorkspaceMeta } from "@/lib/fs/metaStore";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { useDraftStore } from "@/lib/store/useDraftStore";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { queueCloudMove } from "@/lib/cloudMoves";
import { freePath } from "@/lib/fileName";
import { isBrowserNote, listBrowserNotes, putBrowserNote, removeBrowserNote } from "@/lib/fs/browserNotes";
import { addRecent, loadRecent, renameRecent, saveRecent, type RecentItem } from "@/lib/recent";

const WORKSPACES_KEY = "open-workspaces";

const WELCOME_HTML = `
  <h1>Welcome to Z-Note</h1>
  <p>This is your Z-Note workspace. Notes you create are saved in this folder. Nothing leaves your computer unless you turn on sync.</p>
  <p>Press <code>Alt+N</code> for a new file, <code>Alt+Q</code> for a quick note, and <code>Ctrl+P</code> to search or run a command any time.</p>
`;

function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, "").trim();
}

const OPEN_FOLDERS_KEY = "z-note-open-folders";

/** Which sidebar folders were open last time, per workspace. */
function readOpenFolders(): Record<string, Record<string, boolean>> {
  try {
    return JSON.parse(localStorage.getItem(OPEN_FOLDERS_KEY) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

function newWorkspaceId(): string {
  // crypto.randomUUID is available in every browser this app already
  // requires (File System Access is Chromium-only), so no fallback needed.
  return crypto.randomUUID();
}

/** Note ids must be globally unique now that several workspaces can be
 *  open at once — composed as "<workspaceId>::<relative path>" for real
 *  on-disk notes. Files made with no folder open (lib/fs/browserNotes.ts)
 *  keep a plain synthetic id and no workspaceId. */
function compositeId(workspaceId: string, path: string): string {
  return `${workspaceId}::${path}`;
}

interface WorkspaceEntry {
  id: string;
  dirHandle: FileSystemDirectoryHandle;
  name: string;
  folderTree: TreeFolderNode | null;
  /** Every folder's directory handle, keyed by its relative path ("" = root). */
  folderHandles: Record<string, FileSystemDirectoryHandle>;
  /** Which folder paths are expanded in this workspace's Explorer section. */
  expandedFolders: Record<string, boolean>;
  /** Folder paths marked as favorite (persisted alongside file favorites/tags). */
  favoriteFolders: string[];
  /** Cloud workspace key (see WorkspaceMeta.cloudKey); null until assigned. */
  cloudKey: string | null;
}

/** Walks a folder, reads (or creates) its `.z-note-meta.json` sidecar for
 *  tags/favorites, and returns everything needed to add it as an open
 *  workspace: the entry itself plus the notes/tags/handles it contributes
 *  to the app's global lists. Shared by every code path that opens a
 *  workspace folder so they can never drift out of sync with each other. */
async function loadWorkspaceContents(dirHandle: FileSystemDirectoryHandle) {
  const tree = await buildWorkspaceTree(dirHandle);
  const folderHandles = collectFolderHandles(tree, dirHandle);

  let meta = await readWorkspaceMeta(dirHandle);
  if (!meta) {
    meta = emptyMeta(newWorkspaceId());
    await writeWorkspaceMeta(dirHandle, meta);
  }
  const workspaceId = meta.workspaceId;

  const files = flattenTreeFiles(tree);
  const fileHandles: Record<string, FileSystemFileHandle> = {};
  const notes: Note[] = files.map((f) => {
    const id = compositeId(workspaceId, f.name);
    fileHandles[id] = f.handle;
    return {
      id,
      title: pathBasename(f.name).replace(/\.(md|txt|note|canvas)$/, ""),
      type: f.type,
      path: f.name,
      workspaceId,
      tagIds: meta!.noteTags[f.name] ?? [],
      isFavorite: meta!.favorites.includes(f.name),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      hasLocalHandle: true,
    };
  });
  const tags: Tag[] = meta.tags.map((t) => ({ ...t, workspaceId }));

  const entry: WorkspaceEntry = {
    id: workspaceId,
    dirHandle,
    name: dirHandle.name,
    folderTree: tree,
    folderHandles,
    expandedFolders: readOpenFolders()[workspaceId] ?? {},
    favoriteFolders: meta.favoriteFolders,
    cloudKey: meta.cloudKey ?? null,
  };

  return { entry, notes, tags, fileHandles };
}

/** Rebuilds ONE workspace's metadata file from the current global state —
 *  called after any tag/favorite change so it's never lost on reload or
 *  when reopening the folder later (in this or any other browser). */
async function persistWorkspaceMeta(workspaceId: string | undefined, state: WorkspaceState) {
  if (!workspaceId) return; // ephemeral (no folder open) — nothing to persist to
  const entry = state.workspaces.find((w) => w.id === workspaceId);
  if (!entry) return;

  const tags = state.tags
    .filter((t) => t.workspaceId === workspaceId)
    .map(({ id, label, color }) => ({ id, label, color }));
  const noteTags: Record<string, string[]> = {};
  const favorites: string[] = [];
  for (const n of state.notes) {
    if (n.workspaceId !== workspaceId) continue;
    if (n.tagIds.length > 0) noteTags[n.path] = n.tagIds;
    if (n.isFavorite) favorites.push(n.path);
  }
  const meta: WorkspaceMeta = {
    workspaceId,
    tags,
    noteTags,
    favorites,
    favoriteFolders: entry.favoriteFolders,
    ...(entry.cloudKey ? { cloudKey: entry.cloudKey } : {}),
  };
  await writeWorkspaceMeta(entry.dirHandle, meta);
}

/** Writes a no-folder note as it is now to this browser's storage. */
async function keepInBrowser(noteId: string, state: WorkspaceState) {
  const note = state.notes.find((n) => n.id === noteId);
  if (!note || !isBrowserNote(note)) return;
  const { id, title, type, createdAt } = note;
  await putBrowserNote({ id, title, type, createdAt, content: state.noteContents[id] ?? "", updatedAt: new Date().toISOString() });
}

async function persistOpenWorkspaceHandles(state: WorkspaceState) {
  await saveHandleList(WORKSPACES_KEY, state.workspaces.map((w) => w.dirHandle)).catch(() => {});
}

export type CaptureResult =
  | { ok: true; noteId: string }
  | { ok: false; reason: "no-workspace" | "write-failed" };

/** The folder quick captures go to: the active one, else the first. */
function captureWorkspace(state: { workspaces: WorkspaceEntry[]; activeWorkspaceId: string | null }) {
  return state.workspaces.find((w) => w.id === state.activeWorkspaceId) ?? state.workspaces[0];
}

interface WorkspaceState {
  workspaces: WorkspaceEntry[];
  /** Default target workspace for actions that aren't scoped to a specific
   *  Explorer section (New File dialog, Quick Note, Command Palette). */
  activeWorkspaceId: string | null;
  /** True until the folders remembered from last time have been reopened
   *  (or found unavailable) after a page load. Until then a note address
   *  from one of them can't be resolved yet, which isn't the same as it
   *  not existing. */
  restoring: boolean;
  fileHandles: Record<string, FileSystemFileHandle>; // noteId (global) -> handle
  /** In-memory content for notes without a real file yet (e.g. quick notes
   *  saved before any folder was opened). Falls back to disk otherwise. */
  noteContents: Record<string, string>;
  notes: Note[]; // unified list across every open workspace (empty until one is opened)
  tags: Tag[]; // tag registry across every open workspace
  activeTagFilter: string | null;
  isSupported: boolean;

  addWorkspace: () => Promise<void>;
  addDefaultWorkspace: () => Promise<void>;
  changeWorkspaceFolder: (workspaceId: string) => Promise<void>;
  removeWorkspace: (workspaceId: string) => Promise<void>;
  restoreWorkspaces: () => Promise<void>;
  refreshWorkspace: (workspaceId: string) => Promise<void>;
  refreshWorkspaceTreeOnly: (workspaceId: string) => Promise<void>;
  setActiveWorkspace: (workspaceId: string) => void;
  /** Records which cloud workspace this folder syncs to, in memory and in
   *  its hidden metadata file. */
  setWorkspaceCloudKey: (workspaceId: string, cloudKey: string) => Promise<void>;
  getFileHandle: (noteId: string) => FileSystemFileHandle | undefined;
  /** Registers a handle for a note that didn't come from the normal
   *  workspace-open/createNote flow — currently only used by the Scratch
   *  Pad's first "Save As", so subsequent Ctrl+S presses in that tab can
   *  go through the same silent writeFile(handle, ...) path every other
   *  note already uses. */
  registerFileHandle: (noteId: string, handle: FileSystemFileHandle) => void;
  /** Opens or closes a folder in the sidebar ("" is the workspace itself). */
  setFolderOpen: (workspaceId: string, path: string, open: boolean) => void;
  /** Opens every folder on the way to `path`, so what's in it can be seen. */
  revealFolder: (workspaceId: string, path: string) => void;
  toggleFolderFavorite: (workspaceId: string, path: string) => void;
  createFolder: (workspaceId: string, parentPath: string, name: string) => Promise<void>;
  /** Moves a single note into a folder — same workspace or a different
   *  one. Its open text, tab, cloud copy and shares follow. Resolves to
   *  its new path (the name changes if it was taken there), or null if it
   *  didn't move. */
  moveNote: (noteId: string, targetWorkspaceId: string, targetFolderPath: string) => Promise<string | null>;
  /** Moves an entire folder (and everything inside it, recursively) into
   *  another folder — same workspace or a different one. With `newName`,
   *  it is also (or only) renamed. Everything about the files in it
   *  follows, as with moveNote. Resolves to the folder's final path, or
   *  null if nothing moved. */
  moveFolder: (
    source: { workspaceId: string; path: string },
    targetWorkspaceId: string,
    targetFolderPath: string,
    newName?: string
  ) => Promise<string | null>;

  toggleFavorite: (noteId: string) => void;
  recent: RecentItem[];
  touchRecent: (note: Pick<Note, "id" | "title" | "type">) => void;
  /** A note got a new id (renamed, moved) or name. */
  renameInRecent: (oldId: string, newId: string, title?: string) => void;
  forgetRecent: (isGone: (id: string) => boolean) => void;

  /** Quick Note: saves the text as "Quick Notes/<first line>.txt" in the
   *  active (or first) folder, never over an existing file. Local only;
   *  with no folder open nothing is saved. */
  addQuickNote: (text: string) => Promise<CaptureResult>;
  /** Opens `path` in the active (or first) folder, creating it with
   *  `initialContent` only if it isn't on disk (Daily Note, To-do). */
  openOrCreateFile: (path: string, initialContent: string) => Promise<CaptureResult>;
  /** Reopens remembered folders (the click allows Chrome's permission
   *  prompt), or asks for one if none. True when a folder is open. */
  connectWorkspace: () => Promise<boolean>;

  createNote: (title: string, type: NoteType, workspaceId?: string, folderPath?: string) => Promise<Note>;
  /** Renames a note's title and/or file. Resolves to the note's id
   *  afterwards — a new one when its file path changed, since ids are built
   *  from the path (see compositeId). */
  renameNote: (noteId: string, updates: { title?: string; path?: string }) => Promise<string>;
  deleteNote: (noteId: string) => Promise<void>;
  deleteFolder: (workspaceId: string, path: string) => Promise<void>;
  /** Puts a trashed file/folder back. Returns why it couldn't, or null. */
  restoreFromTrash: (workspaceId: string, batchId: string) => Promise<string | null>;

  createTag: (label: string, color: string, workspaceId?: string) => string;
  renameTag: (tagId: string, label: string) => void;
  recolorTag: (tagId: string, color: string) => void;
  deleteTag: (tagId: string) => void;
  assignTag: (noteId: string, tagId: string) => void;
  unassignTag: (noteId: string, tagId: string) => void;
  setActiveTagFilter: (tagId: string | null) => void;

  /** For a file kept in this browser, resolves once it's really stored. */
  setNoteContent: (noteId: string, content: string) => Promise<void>;
  /** Takes a kept file out of this browser (deleted, or saved elsewhere). */
  dropBrowserNote: (noteId: string) => Promise<void>;
}

/** Renamed or moved notes: [[links]] to them in the same folder follow
 *  (lib/linkRewrite.ts). Loaded on demand, as it uses this store too. */
function rewriteLinksLater(workspaceId: string, moves: { oldPath: string; newPath: string }[]) {
  void import("@/lib/linkRewrite").then((m) => m.rewriteLocalLinks(workspaceId, moves));
}

/** A file or folder has a new path on this computer: what's known about
 *  its sharing follows right away (or live editing would stop, and the
 *  next save would write over other people's text), its cloud copy as soon
 *  as it can. Call it in the same step as giving the notes their new ids. */
function followInCloud(fromId: string, oldPath: string, toId: string, newPath: string, isFolder: boolean) {
  const cloudKey = (id: string) => useWorkspaceStore.getState().workspaces.find((w) => w.id === id)?.cloudKey;
  const from = cloudKey(fromId);
  const to = cloudKey(toId);
  const settled = from && to ? useCollabStore.getState().itemMoved(from, oldPath, to, newPath, isFolder) : undefined;
  queueCloudMove(
    [{ workspaceId: fromId, path: oldPath }, { workspaceId: toId, path: newPath }],
    async () => {
      try {
        // Loaded on demand: the sync store uses this one too.
        const { resyncAfterMove } = await import("@/lib/store/useSyncStore");
        await resyncAfterMove(fromId, oldPath, toId, newPath, isFolder);
      } finally {
        settled?.();
      }
    }
  );
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  workspaces: [],
  activeWorkspaceId: null,
  restoring: true,
  fileHandles: {},
  noteContents: {},
  notes: [],
  tags: [],
  activeTagFilter: null,
  isSupported: isFileSystemAccessSupported(),
  recent: [],

  addWorkspace: async () => {
    const dirHandle = await pickDirectoryOrCancel({ id: "z-note-workspace" });
    if (!dirHandle) return; // picker cancelled
    const { entry, notes, tags, fileHandles } = await loadWorkspaceContents(dirHandle);
    set((s) => {
      // Every workspace adds its own notes alongside the others.
      return {
        workspaces: [...s.workspaces.filter((w) => w.id !== entry.id), entry],
        activeWorkspaceId: entry.id,
        notes: [...s.notes.filter((n) => n.workspaceId !== entry.id), ...notes],
        tags: [...s.tags.filter((t) => t.workspaceId !== entry.id), ...tags],
        fileHandles: { ...s.fileHandles, ...fileHandles },
      };
    });
    await persistOpenWorkspaceHandles(get());
  },

  addDefaultWorkspace: async () => {
    const root = await pickDirectoryOrCancel({ id: "z-note-workspace", startIn: "desktop" });
    if (!root) return; // picker cancelled
    const zNoteDir = await getOrCreateSubdirectory(root, "Z-Note");
    let { entry, notes, tags, fileHandles } = await loadWorkspaceContents(zNoteDir);
    if (notes.length === 0) {
      const welcomeHandle = await createFile(zNoteDir, "Welcome.note");
      await writeFile(welcomeHandle, WELCOME_HTML);
      ({ entry, notes, tags, fileHandles } = await loadWorkspaceContents(zNoteDir));
    }
    set((s) => {
      return {
        workspaces: [...s.workspaces.filter((w) => w.id !== entry.id), entry],
        activeWorkspaceId: entry.id,
        notes: [...s.notes.filter((n) => n.workspaceId !== entry.id), ...notes],
        tags: [...s.tags.filter((t) => t.workspaceId !== entry.id), ...tags],
        fileHandles: { ...s.fileHandles, ...fileHandles },
      };
    });
    await persistOpenWorkspaceHandles(get());
  },

  changeWorkspaceFolder: async (workspaceId) => {
    const dirHandle = await pickDirectoryOrCancel({ id: "z-note-workspace" });
    if (!dirHandle) return; // picker cancelled
    const { entry, notes, tags, fileHandles } = await loadWorkspaceContents(dirHandle);
    set((s) => ({
      // Swap this slot's folder for a new one. The new folder may carry an
      // entirely different id (ids live in each folder's own metadata
      // file), so drop anything tied to either the old or new id first.
      workspaces: s.workspaces.map((w) => (w.id === workspaceId ? entry : w)),
      notes: [
        ...s.notes.filter((n) => n.workspaceId !== workspaceId && n.workspaceId !== entry.id),
        ...notes,
      ],
      tags: [
        ...s.tags.filter((t) => t.workspaceId !== workspaceId && t.workspaceId !== entry.id),
        ...tags,
      ],
      fileHandles: {
        ...Object.fromEntries(
          Object.entries(s.fileHandles).filter(([id]) => !id.startsWith(`${workspaceId}::`))
        ),
        ...fileHandles,
      },
      activeWorkspaceId: entry.id,
    }));
    // Tabs pointing at the old workspace's notes are now stale.
    useTabsStore.getState().closeTabsMatching((id) => id.startsWith(`${workspaceId}::`));
    await persistOpenWorkspaceHandles(get());
  },

  removeWorkspace: async (workspaceId) => {
    set((s) => ({
      workspaces: s.workspaces.filter((w) => w.id !== workspaceId),
      notes: s.notes.filter((n) => n.workspaceId !== workspaceId),
      tags: s.tags.filter((t) => t.workspaceId !== workspaceId),
      fileHandles: Object.fromEntries(
        Object.entries(s.fileHandles).filter(([id]) => !id.startsWith(`${workspaceId}::`))
      ),
      activeWorkspaceId:
        s.activeWorkspaceId === workspaceId
          ? s.workspaces.find((w) => w.id !== workspaceId)?.id ?? null
          : s.activeWorkspaceId,
    }));
    useTabsStore.getState().closeTabsMatching((id) => id.startsWith(`${workspaceId}::`));
    await persistOpenWorkspaceHandles(get());
  },

  restoreWorkspaces: async () => {
    try {
      const kept = await listBrowserNotes();
      set((s) => {
        const fresh = kept.filter((k) => !s.notes.some((n) => n.id === k.id));
        return {
          notes: [
            ...s.notes,
            ...fresh.map(({ id, title, type, createdAt, updatedAt }): Note => ({
              id, title, type, createdAt, updatedAt,
              path: `${sanitizeFileName(title) || id}.${type}`,
              tagIds: [],
              isFavorite: false,
              hasLocalHandle: false,
            })),
          ],
          noteContents: { ...s.noteContents, ...Object.fromEntries(fresh.map((k) => [k.id, k.content])) },
        };
      });
    } catch (err) {
      console.error("Couldn't read the files kept in this browser.", err);
    }
    try {
      if (!isFileSystemAccessSupported()) return;
      const handles = await getHandleList(WORKSPACES_KEY);
      if (handles.length === 0) return;

      const loaded: { entry: WorkspaceEntry; notes: Note[]; tags: Tag[]; fileHandles: Record<string, FileSystemFileHandle> }[] = [];
      for (const handle of handles) {
        try {
          const granted = await ensurePermission(handle);
          if (!granted) continue;
          loaded.push(await loadWorkspaceContents(handle));
        } catch {
          // This one folder is gone or inaccessible — skip it, keep the rest.
        }
      }
      if (loaded.length === 0) return;

      set((s) => ({
        workspaces: loaded.map((l) => l.entry),
        activeWorkspaceId: loaded[0].entry.id,
        // Files that aren't in any folder stay.
        notes: [...loaded.flatMap((l) => l.notes), ...s.notes.filter((n) => !n.workspaceId)],
        tags: loaded.flatMap((l) => l.tags),
        fileHandles: Object.assign(
          Object.fromEntries(Object.entries(s.fileHandles).filter(([id]) => !id.includes("::"))),
          ...loaded.map((l) => l.fileHandles)
        ),
      }));
    } catch {
      // Nothing remembered, or permission silently denied — stay with no
      // folder open (the starting state).
    } finally {
      set({ restoring: false });
    }
  },

  /** Re-walks one workspace's folder from disk. Called after any operation
   *  that adds/removes/renames a file or folder in it so its Explorer
   *  section always mirrors what's actually on disk. */
  refreshWorkspace: async (workspaceId) => {
    const state = get();
    const entry = state.workspaces.find((w) => w.id === workspaceId);
    if (!entry) return;

    const tree = await buildWorkspaceTree(entry.dirHandle);
    const folderHandles = collectFolderHandles(tree, entry.dirHandle);
    const files = flattenTreeFiles(tree);
    const meta = (await readWorkspaceMeta(entry.dirHandle)) ?? emptyMeta(workspaceId);

    const fileHandles: Record<string, FileSystemFileHandle> = {};
    const prevById = new Map(state.notes.map((n) => [n.id, n]));
    const freshNotes: Note[] = files.map((f) => {
      const id = compositeId(workspaceId, f.name);
      fileHandles[id] = f.handle;
      const prev = prevById.get(id);
      return {
        id,
        title: pathBasename(f.name).replace(/\.(md|txt|note|canvas)$/, ""),
        type: f.type,
        path: f.name,
        workspaceId,
        tagIds: prev ? prev.tagIds : meta.noteTags[f.name] ?? [],
        isFavorite: prev ? prev.isFavorite : meta.favorites.includes(f.name),
        createdAt: prev ? prev.createdAt : new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        hasLocalHandle: true,
      };
    });

    set((s) => ({
      workspaces: s.workspaces.map((w) =>
        w.id === workspaceId ? { ...w, folderTree: tree, folderHandles } : w
      ),
      notes: [...s.notes.filter((n) => n.workspaceId !== workspaceId), ...freshNotes],
      fileHandles: {
        ...Object.fromEntries(Object.entries(s.fileHandles).filter(([id]) => !id.startsWith(`${workspaceId}::`))),
        ...fileHandles,
      },
    }));
  },

  /** Like refreshWorkspace, but only touches the folder tree — used after a
   *  rename/move, where regenerating `notes` wholesale (which would
   *  reassign ids from the new on-disk paths) would orphan the tab/route
   *  that's currently showing that note. */
  refreshWorkspaceTreeOnly: async (workspaceId) => {
    const entry = get().workspaces.find((w) => w.id === workspaceId);
    if (!entry) return;
    const tree = await buildWorkspaceTree(entry.dirHandle);
    const folderHandles = collectFolderHandles(tree, entry.dirHandle);
    set((s) => ({
      workspaces: s.workspaces.map((w) => (w.id === workspaceId ? { ...w, folderTree: tree, folderHandles } : w)),
    }));
  },

  setActiveWorkspace: (workspaceId) => set({ activeWorkspaceId: workspaceId }),

  setWorkspaceCloudKey: async (workspaceId, cloudKey) => {
    set((s) => ({ workspaces: s.workspaces.map((w) => (w.id === workspaceId ? { ...w, cloudKey } : w)) }));
    await persistWorkspaceMeta(workspaceId, get());
  },

  setFolderOpen: (workspaceId, path, open) => {
    set((s) => ({
      workspaces: s.workspaces.map((w) =>
        w.id === workspaceId ? { ...w, expandedFolders: { ...w.expandedFolders, [path]: open } } : w
      ),
    }));
    const expanded = get().workspaces.find((w) => w.id === workspaceId)?.expandedFolders ?? {};
    // Only what differs from the start (workspaces open, folders closed)
    // and still exists, so it doesn't grow forever.
    const kept = Object.fromEntries(Object.entries(expanded).filter(([p, isOpen]) => isOpen !== (p === "")));
    try {
      localStorage.setItem(OPEN_FOLDERS_KEY, JSON.stringify({ ...readOpenFolders(), [workspaceId]: kept }));
    } catch {
      // Storage blocked: just not remembered.
    }
  },

  revealFolder: (workspaceId, path) => {
    const isOpen = (p: string) =>
      get().workspaces.find((w) => w.id === workspaceId)?.expandedFolders[p] ?? p === "";
    const parts = path ? path.split("/") : [];
    for (let i = 0; i <= parts.length; i++) {
      const p = parts.slice(0, i).join("/");
      if (!isOpen(p)) get().setFolderOpen(workspaceId, p, true);
    }
  },

  toggleFolderFavorite: (workspaceId, path) => {
    set((s) => ({
      workspaces: s.workspaces.map((w) =>
        w.id === workspaceId
          ? {
              ...w,
              favoriteFolders: w.favoriteFolders.includes(path)
                ? w.favoriteFolders.filter((p) => p !== path)
                : [...w.favoriteFolders, path],
            }
          : w
      ),
    }));
    persistWorkspaceMeta(workspaceId, get());
  },

  createFolder: async (workspaceId, parentPath, name) => {
    const safeName = sanitizeFileName(name);
    if (!safeName) return;
    const entry = get().workspaces.find((w) => w.id === workspaceId);
    if (!entry) return;
    await getOrCreateNestedDirectory(entry.dirHandle, parentPath ? `${parentPath}/${safeName}` : safeName);
    await get().refreshWorkspace(workspaceId);
    get().revealFolder(workspaceId, parentPath);
  },

  getFileHandle: (noteId) => get().fileHandles[noteId],
  registerFileHandle: (noteId, handle) => set((s) => ({ fileHandles: { ...s.fileHandles, [noteId]: handle } })),

  moveNote: async (noteId, targetWorkspaceId, targetFolderPath) => {
    const state = get();
    const note = state.notes.find((n) => n.id === noteId);
    if (!note || !note.hasLocalHandle || !note.workspaceId) return null;
    const savedBefore = useDraftStore.getState().savedContent[noteId];
    const sourceEntry = state.workspaces.find((w) => w.id === note.workspaceId);
    const targetEntry = state.workspaces.find((w) => w.id === targetWorkspaceId);
    if (!sourceEntry || !targetEntry) return null;

    const sameWorkspace = note.workspaceId === targetWorkspaceId;
    const sourceParentPath = pathDirname(note.path);
    if (sameWorkspace && sourceParentPath === targetFolderPath) return null; // dropped back in place

    try {
      const targetDir =
        targetEntry.folderHandles[targetFolderPath] ??
        (await getOrCreateNestedDirectory(targetEntry.dirHandle, targetFolderPath));
      const baseName = pathBasename(note.path);
      const finalName = await getUniqueName(targetDir, baseName, "file");

      const sourceHandle = state.fileHandles[noteId];
      const contents = sourceHandle ? await readFile(sourceHandle) : "";
      const newHandle = await createFile(targetDir, finalName);
      await writeFile(newHandle, contents);

      const sourceParentHandle = sourceEntry.folderHandles[sourceParentPath] ?? sourceEntry.dirHandle;
      await sourceParentHandle.removeEntry(baseName);

      const newPath = targetFolderPath ? `${targetFolderPath}/${finalName}` : finalName;
      const newId = compositeId(targetWorkspaceId, newPath);
      const newTitle = finalName.replace(/\.(md|txt|note|canvas)$/, "");

      set((s) => {
        const fileHandles = { ...s.fileHandles };
        delete fileHandles[noteId];
        fileHandles[newId] = newHandle;
        return {
          notes: [
            {
              ...note,
              id: newId,
              path: newPath,
              workspaceId: targetWorkspaceId,
              title: newTitle,
              // Tags are workspace-scoped — moving to a different workspace
              // would leave the note pointing at tags that don't exist there.
              tagIds: sameWorkspace ? note.tagIds : [],
              updatedAt: new Date().toISOString(),
            },
            ...s.notes.filter((n) => n.id !== noteId),
          ],
          fileHandles,
        };
      });

      useDraftStore.getState().moveNoteId(noteId, newId, newTitle, savedBefore);
      followInCloud(sourceEntry.id, note.path, targetEntry.id, newPath, false);
      get().renameInRecent(noteId, newId, newTitle);
      if (sameWorkspace) rewriteLinksLater(targetWorkspaceId, [{ oldPath: note.path, newPath }]);
      await get().refreshWorkspaceTreeOnly(sourceEntry.id);
      if (targetEntry.id !== sourceEntry.id) await get().refreshWorkspaceTreeOnly(targetEntry.id);
      await persistWorkspaceMeta(sourceEntry.id, get());
      if (targetEntry.id !== sourceEntry.id) await persistWorkspaceMeta(targetEntry.id, get());
      return newPath;
    } catch (err) {
      console.error("Failed to move file.", err);
      return null;
    }
  },

  moveFolder: async (source, targetWorkspaceId, targetFolderPath, newName) => {
    const state = get();
    const sourceEntry = state.workspaces.find((w) => w.id === source.workspaceId);
    const targetEntry = state.workspaces.find((w) => w.id === targetWorkspaceId);
    if (!sourceEntry || !targetEntry) return null;
    const renameTo = newName === undefined ? null : sanitizeFileName(newName);
    if (renameTo === "") return null;
    const renaming = renameTo !== null && renameTo !== pathBasename(source.path);

    // Refuse to move a folder into itself or one of its own descendants.
    if (
      targetWorkspaceId === source.workspaceId &&
      (targetFolderPath === source.path || targetFolderPath.startsWith(`${source.path}/`))
    ) {
      return null;
    }
    const sourceParentPath = pathDirname(source.path);
    if (targetWorkspaceId === source.workspaceId && sourceParentPath === targetFolderPath && !renaming) return null;

    const sourceDirHandle = sourceEntry.folderHandles[source.path];
    if (!sourceDirHandle) return null;
    const { savedContent: savedBefore } = useDraftStore.getState();

    try {
      const targetParentDir =
        targetEntry.folderHandles[targetFolderPath] ??
        (await getOrCreateNestedDirectory(targetEntry.dirHandle, targetFolderPath));
      const baseName = pathBasename(source.path);
      const finalName = await getUniqueName(targetParentDir, renameTo ?? baseName, "folder");
      const newRootDir = await targetParentDir.getDirectoryHandle(finalName, { create: true });
      const newRootPath = targetFolderPath ? `${targetFolderPath}/${finalName}` : finalName;

      const idMap: { oldId: string; newId: string; oldPath: string; newPath: string; newTitle: string }[] = [];
      const newFileHandles: Record<string, FileSystemFileHandle> = {};

      // Recursively copies every file and subfolder into the new location,
      // byte for byte. That includes files Z-Note can't open (PDFs, photos…):
      // the original folder is removed afterwards, so anything skipped here
      // would be lost.
      async function copyRecursive(
        srcDir: FileSystemDirectoryHandle,
        destDir: FileSystemDirectoryHandle,
        srcRelPath: string,
        destRelPath: string
      ) {
        // @ts-expect-error - async iterator typing varies by TS lib version
        for await (const [name, handle] of srcDir.entries()) {
          const childSrcPath = srcRelPath ? `${srcRelPath}/${name}` : name;
          const childDestPath = destRelPath ? `${destRelPath}/${name}` : name;
          if (handle.kind === "directory") {
            const childDestDir = await destDir.getDirectoryHandle(name, { create: true });
            await copyRecursive(handle as FileSystemDirectoryHandle, childDestDir, childSrcPath, childDestPath);
          } else {
            const file = await (handle as FileSystemFileHandle).getFile();
            const newFileHandle = await destDir.getFileHandle(name, { create: true });
            const writable = await newFileHandle.createWritable();
            await writable.write(file);
            await writable.close();
            if (!inferType(name)) continue;
            const oldId = compositeId(source.workspaceId, childSrcPath);
            const newId = compositeId(targetWorkspaceId, childDestPath);
            newFileHandles[newId] = newFileHandle;
            idMap.push({ oldId, newId, oldPath: childSrcPath, newPath: childDestPath, newTitle: name.replace(/\.(md|txt|note|canvas)$/, "") });
          }
        }
      }

      try {
        await copyRecursive(sourceDirHandle, newRootDir, source.path, newRootPath);
      } catch (err) {
        // The original is untouched; don't leave half a copy next to it.
        await targetParentDir.removeEntry(finalName, { recursive: true }).catch(() => undefined);
        throw err;
      }

      // Only remove the original after every file has been copied successfully.
      const sourceParentHandle = sourceEntry.folderHandles[sourceParentPath] ?? sourceEntry.dirHandle;
      await sourceParentHandle.removeEntry(baseName, { recursive: true });

      const wasFavorited = sourceEntry.favoriteFolders.includes(source.path);
      const sameWorkspace = targetWorkspaceId === source.workspaceId;
      set((s) => {
        const idMapByOld = new Map(idMap.map((m) => [m.oldId, m]));
        const notes = s.notes.map((n) => {
          const m = idMapByOld.get(n.id);
          if (!m) return n;
          return {
            ...n,
            id: m.newId,
            path: m.newPath,
            workspaceId: targetWorkspaceId,
            title: m.newTitle,
            tagIds: sameWorkspace ? n.tagIds : [],
            updatedAt: new Date().toISOString(),
          };
        });
        const fileHandles = { ...s.fileHandles };
        for (const m of idMap) delete fileHandles[m.oldId];
        Object.assign(fileHandles, newFileHandles);
        const workspaces = s.workspaces.map((w) => {
          if (w.id === sourceEntry.id) {
            // Drop the moved folder and any favorited descendants — their
            // old paths no longer exist in this workspace.
            const favoriteFolders = w.favoriteFolders.filter(
              (p) => p !== source.path && !p.startsWith(`${source.path}/`)
            );
            return w.id === targetEntry.id
              ? { ...w, favoriteFolders: wasFavorited ? [...favoriteFolders, newRootPath] : favoriteFolders }
              : { ...w, favoriteFolders };
          }
          if (w.id === targetEntry.id && wasFavorited) {
            return { ...w, favoriteFolders: [...w.favoriteFolders, newRootPath] };
          }
          return w;
        });
        return { notes, fileHandles, workspaces };
      });

      for (const m of idMap) {
        useDraftStore.getState().moveNoteId(m.oldId, m.newId, m.newTitle, savedBefore[m.oldId]);
        get().renameInRecent(m.oldId, m.newId, m.newTitle);
      }
      followInCloud(sourceEntry.id, source.path, targetEntry.id, newRootPath, true);
      if (sameWorkspace) rewriteLinksLater(targetWorkspaceId, idMap.map((m) => ({ oldPath: m.oldPath, newPath: m.newPath })));

      const workspacesToRefresh = new Set([sourceEntry.id, targetEntry.id]);
      for (const id of workspacesToRefresh) await get().refreshWorkspaceTreeOnly(id);
      for (const id of workspacesToRefresh) await persistWorkspaceMeta(id, get());
      return newRootPath;
    } catch (err) {
      console.error("Failed to move folder.", err);
      return null;
    }
  },

  toggleFavorite: (noteId) => {
    set((state) => ({
      notes: state.notes.map((n) => (n.id === noteId ? { ...n, isFavorite: !n.isFavorite } : n)),
    }));
    const note = get().notes.find((n) => n.id === noteId);
    persistWorkspaceMeta(note?.workspaceId, get());
  },

  touchRecent: (note) => updateRecent((list) => addRecent(list, note)),
  renameInRecent: (oldId, newId, title) => updateRecent((list) => renameRecent(list, oldId, newId, title)),
  forgetRecent: (isGone) => updateRecent((list) => list.filter((r) => !isGone(r.id))),

  addQuickNote: async (text) => {
    const entry = captureWorkspace(get());
    if (!entry) return { ok: false, reason: "no-workspace" };
    try {
      const { handle, path } = await writeUniqueFile(
        entry.dirHandle,
        QUICK_NOTES_FOLDER,
        quickNoteBaseName(text, new Date()),
        "txt",
        text
      );
      const noteId = compositeId(entry.id, path);
      set((s) => ({ fileHandles: { ...s.fileHandles, [noteId]: handle } }));
      await get().refreshWorkspace(entry.id);
      return { ok: true, noteId };
    } catch (err) {
      console.error("Failed to write quick note to disk.", err);
      return { ok: false, reason: "write-failed" };
    }
  },

  openOrCreateFile: async (path, initialContent) => {
    const entry = captureWorkspace(get());
    if (!entry) return { ok: false, reason: "no-workspace" };
    try {
      const { handle, created } = await ensureFile(entry.dirHandle, path, initialContent);
      const noteId = compositeId(entry.id, path);
      set((s) => ({ fileHandles: { ...s.fileHandles, [noteId]: handle } }));
      // A file that was already on disk but isn't listed yet (made on
      // another device, or before a refresh) needs the re-walk too.
      if (created || !get().notes.some((n) => n.id === noteId)) await get().refreshWorkspace(entry.id);
      return { ok: true, noteId };
    } catch (err) {
      console.error("Failed to open or create file.", err);
      return { ok: false, reason: "write-failed" };
    }
  },

  connectWorkspace: async () => {
    // Called from a click, so Chrome may show its "allow this folder
    // again?" prompt for folders remembered from last time.
    // Browsers without folder access (Firefox, Safari) can't open one:
    // treat it like a cancelled picker, nothing happens.
    if (!isFileSystemAccessSupported()) return false;
    try {
      await get().restoreWorkspaces();
      if (get().workspaces.length === 0) await get().addWorkspace();
    } catch (err) {
      console.error("Couldn't open a folder.", err);
    }
    return get().workspaces.length > 0;
  },

  createNote: async (title, type, workspaceId, folderPath = "") => {
    const id =
      type === "canvas" ? `canvas-${Date.now()}` : type === "note" ? `note-${Date.now()}` : `md-${Date.now()}`;
    const now = new Date().toISOString();
    const extension = type === "canvas" ? "canvas" : type;
    const state = get();
    const targetWorkspaceId = workspaceId ?? state.activeWorkspaceId ?? undefined;
    const entry = targetWorkspaceId ? state.workspaces.find((w) => w.id === targetWorkspaceId) : undefined;
    let path = `${sanitizeFileName(title) || id}.${extension}`;
    let hasLocalHandle = false;
    let noteId = id;

    if (entry) {
      try {
        // Resolve (or create) the target folder so notes can be created
        // directly inside a nested Explorer folder, not just the root.
        const targetDir =
          entry.folderHandles[folderPath] ?? (await getOrCreateNestedDirectory(entry.dirHandle, folderPath));
        // Never onto an existing file: opening it "for creation" and
        // writing "" would blank it. Same "name (2)" rule as moves.
        const fileName = await getUniqueName(targetDir, `${sanitizeFileName(title) || id}.${extension}`, "file");
        const handle = await createFile(targetDir, fileName);
        await writeFile(handle, "");
        hasLocalHandle = true;
        path = folderPath ? `${folderPath}/${fileName}` : fileName;
        noteId = compositeId(entry.id, path);
        set((s) => ({ fileHandles: { ...s.fileHandles, [noteId]: handle } }));
      } catch (err) {
        console.error("Failed to create file on disk, keeping it in this browser.", err);
      }
    }

    // No folder: the same "name (2)" rule among the files kept here.
    const inBrowser = { id: noteId, workspaceId: undefined, hasLocalHandle };
    if (isBrowserNote(inBrowser)) {
      const typed = path;
      path = freePath(typed, get().notes.filter(isBrowserNote).map((n) => n.path));
      if (path !== typed) title = path.slice(0, path.lastIndexOf("."));
    }

    const note: Note = {
      id: noteId,
      title,
      type,
      path,
      workspaceId: hasLocalHandle ? entry?.id : undefined,
      tagIds: [],
      isFavorite: false,
      createdAt: now,
      updatedAt: now,
      hasLocalHandle,
    };
    set((s) => ({ notes: [note, ...s.notes.filter((n) => n.id !== noteId)] }));
    if (hasLocalHandle && entry) await get().refreshWorkspace(entry.id);
    else await keepInBrowser(noteId, get()).catch((err) => console.error("Couldn't keep the file in this browser.", err));
    return note;
  },

  renameNote: async (noteId, updates) => {
    const state = get();
    const note = state.notes.find((n) => n.id === noteId);
    if (!note) return noteId;
    const savedBefore = useDraftStore.getState().savedContent[noteId];
    const entry = note.workspaceId ? state.workspaces.find((w) => w.id === note.workspaceId) : undefined;

    let newPath = updates.path ?? note.path;
    // Kept in this browser: there are no folders to put it in, only a name.
    if (isBrowserNote(note)) newPath = pathBasename(newPath);

    if (note.hasLocalHandle && entry && newPath !== note.path) {
      const oldParentPath = pathDirname(note.path);
      const newParentPath = pathDirname(newPath);
      const newName = pathBasename(newPath);
      try {
        if (oldParentPath === newParentPath) {
          // Simple rename within the same folder. Never onto another
          // existing file (that would overwrite it): pick a free name like
          // "name (2)" instead, the same as moves do.
          const parentHandle = entry.folderHandles[oldParentPath] ?? entry.dirHandle;
          const freeName =
            newName.toLowerCase() === pathBasename(note.path).toLowerCase()
              ? newName
              : await getUniqueName(parentHandle, newName, "file");
          newPath = oldParentPath ? `${oldParentPath}/${freeName}` : freeName;
          const newHandle = await renameFile(parentHandle, pathBasename(note.path), freeName);
          set((s) => ({ fileHandles: { ...s.fileHandles, [noteId]: newHandle } }));
        } else {
          // The target folder changed too — move the file: write its
          // contents into the new folder, then remove the old entry.
          const oldHandle = state.fileHandles[noteId];
          const contents = oldHandle ? await readFile(oldHandle) : "";
          const newParentHandle =
            entry.folderHandles[newParentPath] ?? (await getOrCreateNestedDirectory(entry.dirHandle, newParentPath));
          const freeName = await getUniqueName(newParentHandle, newName, "file");
          newPath = newParentPath ? `${newParentPath}/${freeName}` : freeName;
          const newHandle = await createFile(newParentHandle, freeName);
          await writeFile(newHandle, contents);
          const oldParentHandle = entry.folderHandles[oldParentPath] ?? entry.dirHandle;
          await oldParentHandle.removeEntry(pathBasename(note.path));
          set((s) => ({ fileHandles: { ...s.fileHandles, [noteId]: newHandle } }));
        }
      } catch (err) {
        console.error("Failed to rename/move file on disk, keeping the old filename.", err);
        newPath = note.path;
      }
    }

    // A real on-disk note's id is "<workspaceId>::<path>", so a new path
    // means a new id — the same thing moveNote does. Keeping the old id
    // would leave the open tab pointing at a note that vanishes the next
    // time the folder is re-read from disk.
    const newId =
      note.workspaceId && newPath !== note.path && noteId === compositeId(note.workspaceId, note.path)
        ? compositeId(note.workspaceId, newPath)
        : noteId;
    const newTitle = updates.title ?? note.title;

    set((s) => {
      const notes = s.notes.map((n) =>
        n.id === noteId ? { ...n, id: newId, title: newTitle, path: newPath, updatedAt: new Date().toISOString() } : n
      );
      if (newId === noteId) return { notes };
      const fileHandles = { ...s.fileHandles };
      if (fileHandles[noteId]) {
        fileHandles[newId] = fileHandles[noteId];
        delete fileHandles[noteId];
      }
      const noteContents = { ...s.noteContents };
      if (noteId in noteContents) {
        noteContents[newId] = noteContents[noteId];
        delete noteContents[noteId];
      }
      return {
        notes,
        fileHandles,
        noteContents,
      };
    });
    if (newId !== noteId || updates.title) useDraftStore.getState().moveNoteId(noteId, newId, newTitle, savedBefore);
    if (note.workspaceId && newPath !== note.path) followInCloud(note.workspaceId, note.path, note.workspaceId, newPath, false);
    get().renameInRecent(noteId, newId, newTitle);
    if (isBrowserNote(note)) {
      await keepInBrowser(noteId, get()).catch((err) => console.error("Couldn't keep the new name in this browser.", err));
    }
    if (note.hasLocalHandle && entry) get().refreshWorkspaceTreeOnly(entry.id);
    if (note.workspaceId) persistWorkspaceMeta(note.workspaceId, get());

    if (note.workspaceId && newPath !== note.path) {
      rewriteLinksLater(note.workspaceId, [{ oldPath: note.path, newPath }]);
    }
    return newId;
  },

  deleteNote: async (noteId) => {
    const state = get();
    const note = state.notes.find((n) => n.id === noteId);
    if (!note) return;

    if (note.hasLocalHandle && note.workspaceId) {
      const entry = state.workspaces.find((w) => w.id === note.workspaceId);
      if (entry) {
        try {
          // Into the folder's trash, with its tags, so it can be restored.
          await moveToLocalTrash(entry.dirHandle, {
            path: note.path,
            isFolder: false,
            noteTags: note.tagIds.length ? { [note.path]: note.tagIds } : {},
            favorites: note.isFavorite ? [note.path] : [],
            favoriteFolders: [],
          });
        } catch (err) {
          console.error("Failed to delete file from disk.", err);
          return;
        }
      }
    }

    set((s) => {
      const fileHandles = { ...s.fileHandles };
      delete fileHandles[noteId];
      return {
        notes: s.notes.filter((n) => n.id !== noteId),
        fileHandles,
      };
    });
    get().forgetRecent((id) => id === noteId);
    if (isBrowserNote(note)) await get().dropBrowserNote(noteId);
    useTabsStore.getState().closeTabsMatching((id) => id === noteId);
    useDraftStore.getState().clear(noteId);

    if (note.workspaceId) {
      await get().refreshWorkspaceTreeOnly(note.workspaceId);
      await persistWorkspaceMeta(note.workspaceId, get());
    }
  },

  deleteFolder: async (workspaceId, path) => {
    const state = get();
    const entry = state.workspaces.find((w) => w.id === workspaceId);
    if (!entry) return;

    const inside = (p: string) => p === path || p.startsWith(`${path}/`);
    const notesInside = state.notes.filter((n) => n.workspaceId === workspaceId && inside(n.path));
    try {
      // Into the folder's trash, with its tags and favorites, so it can be restored.
      await moveToLocalTrash(entry.dirHandle, {
        path,
        isFolder: true,
        noteTags: Object.fromEntries(notesInside.filter((n) => n.tagIds.length).map((n) => [n.path, n.tagIds])),
        favorites: notesInside.filter((n) => n.isFavorite).map((n) => n.path),
        favoriteFolders: entry.favoriteFolders.filter(inside),
      });
    } catch (err) {
      console.error("Failed to delete folder from disk.", err);
      return;
    }

    const removedIds = new Set(
      state.notes
        .filter((n) => n.workspaceId === workspaceId && (n.path === path || n.path.startsWith(`${path}/`)))
        .map((n) => n.id)
    );
    set((s) => {
      const fileHandles = { ...s.fileHandles };
      for (const id of removedIds) delete fileHandles[id];
      return {
        notes: s.notes.filter((n) => !removedIds.has(n.id)),
        fileHandles,
        workspaces: s.workspaces.map((w) =>
          w.id === workspaceId
            ? { ...w, favoriteFolders: w.favoriteFolders.filter((p) => p !== path && !p.startsWith(`${path}/`)) }
            : w
        ),
      };
    });
    get().forgetRecent((id) => removedIds.has(id));
    useTabsStore.getState().closeTabsMatching((id) => removedIds.has(id));
    removedIds.forEach((id) => useDraftStore.getState().clear(id));

    await get().refreshWorkspaceTreeOnly(workspaceId);
    await persistWorkspaceMeta(workspaceId, get());
  },

  restoreFromTrash: async (workspaceId, batchId) => {
    const entry = get().workspaces.find((w) => w.id === workspaceId);
    if (!entry) return "That folder isn't open.";
    let result: Awaited<ReturnType<typeof restoreLocalTrash>>;
    try {
      result = await restoreLocalTrash(entry.dirHandle, batchId);
    } catch (err) {
      console.error("Failed to restore from the trash.", err);
      return "Couldn't restore it. Try again.";
    }
    if ("problem" in result) return result.problem;
    const { info } = result;

    await get().refreshWorkspace(workspaceId);
    // Its tags (those that still exist) and favorites come back too.
    const tagIds = new Set(get().tags.map((t) => t.id));
    set((s) => ({
      notes: s.notes.map((n) => {
        if (n.workspaceId !== workspaceId) return n;
        const tags = info.noteTags[n.path]?.filter((id) => tagIds.has(id));
        const fav = info.favorites.includes(n.path);
        return tags?.length || fav ? { ...n, tagIds: tags?.length ? tags : n.tagIds, isFavorite: n.isFavorite || fav } : n;
      }),
      workspaces: s.workspaces.map((w) =>
        w.id === workspaceId
          ? { ...w, favoriteFolders: [...w.favoriteFolders, ...info.favoriteFolders.filter((p) => !w.favoriteFolders.includes(p))] }
          : w
      ),
    }));
    await persistWorkspaceMeta(workspaceId, get());
    return null;
  },

  createTag: (label, color, workspaceId) => {
    const targetWorkspaceId = workspaceId ?? get().activeWorkspaceId ?? undefined;
    const id = `tag-${Date.now()}`;
    set((s) => ({ tags: [...s.tags, { id, label, color, workspaceId: targetWorkspaceId }] }));
    persistWorkspaceMeta(targetWorkspaceId, get());
    return id;
  },

  renameTag: (tagId, label) => {
    set((s) => ({ tags: s.tags.map((t) => (t.id === tagId ? { ...t, label } : t)) }));
    const tag = get().tags.find((t) => t.id === tagId);
    persistWorkspaceMeta(tag?.workspaceId, get());
  },

  recolorTag: (tagId, color) => {
    set((s) => ({ tags: s.tags.map((t) => (t.id === tagId ? { ...t, color } : t)) }));
    const tag = get().tags.find((t) => t.id === tagId);
    persistWorkspaceMeta(tag?.workspaceId, get());
  },

  deleteTag: (tagId) => {
    const workspaceId = get().tags.find((t) => t.id === tagId)?.workspaceId;
    set((s) => ({
      tags: s.tags.filter((t) => t.id !== tagId),
      notes: s.notes.map((n) => ({ ...n, tagIds: n.tagIds.filter((id) => id !== tagId) })),
      activeTagFilter: s.activeTagFilter === tagId ? null : s.activeTagFilter,
    }));
    persistWorkspaceMeta(workspaceId, get());
  },

  assignTag: (noteId, tagId) => {
    set((s) => ({
      notes: s.notes.map((n) =>
        n.id === noteId && !n.tagIds.includes(tagId) ? { ...n, tagIds: [...n.tagIds, tagId] } : n
      ),
    }));
    const note = get().notes.find((n) => n.id === noteId);
    persistWorkspaceMeta(note?.workspaceId, get());
  },

  unassignTag: (noteId, tagId) => {
    set((s) => ({
      notes: s.notes.map((n) => (n.id === noteId ? { ...n, tagIds: n.tagIds.filter((id) => id !== tagId) } : n)),
    }));
    const note = get().notes.find((n) => n.id === noteId);
    persistWorkspaceMeta(note?.workspaceId, get());
  },

  setActiveTagFilter: (tagId) => set({ activeTagFilter: tagId }),

  setNoteContent: async (noteId, content) => {
    set((s) => ({ noteContents: { ...s.noteContents, [noteId]: content } }));
    await keepInBrowser(noteId, get());
  },

  dropBrowserNote: async (noteId) => {
    set((s) => {
      const noteContents = { ...s.noteContents };
      delete noteContents[noteId];
      return { notes: s.notes.filter((n) => n.id !== noteId), noteContents };
    });
    await removeBrowserNote(noteId).catch((err) => console.error("Couldn't remove the browser copy.", err));
  },
}));

/** What was remembered is read the first time it's needed in a browser
 *  (never while the page is made on the server), before anything is added. */
let recentLoaded = false;
export function updateRecent(change: (list: RecentItem[]) => RecentItem[]) {
  const list = recentLoaded ? useWorkspaceStore.getState().recent : loadRecent();
  recentLoaded = true;
  const next = change(list);
  useWorkspaceStore.setState({ recent: next });
  saveRecent(next);
}
