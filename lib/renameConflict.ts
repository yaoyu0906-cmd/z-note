import { create } from "zustand";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { resyncAfterMove } from "@/lib/store/useSyncStore";
import { getUniqueName } from "@/lib/fs/fileSystemAccess";

/**
 * Renaming a synced item from the Cloud list renames its local copy too
 * (a local file is matched to its cloud copy by having the same path in
 * the same cloud group, so both must end up with the same name to keep
 * syncing). If a DIFFERENT local file or folder already has the wanted
 * name, nothing is renamed yet: the person is asked to either pick another
 * name for this item, or rename that other local item out of the way.
 */

export class LocalNameTakenError extends Error {
  constructor(
    public workspaceId: string,
    public parentPath: string,
    public wantedName: string,
    public isFolder: boolean
  ) {
    super(`“${wantedName}” already exists in your folder on this computer.`);
    this.name = "LocalNameTakenError";
  }
}

async function existsIn(dir: FileSystemDirectoryHandle, name: string): Promise<boolean> {
  for (const get of [() => dir.getFileHandle(name), () => dir.getDirectoryHandle(name)]) {
    try {
      await get();
      return true;
    } catch {
      // not this kind
    }
  }
  return false;
}

/** Throws LocalNameTakenError if something other than `ownPath` already
 *  sits at parentPath/newName in this local workspace. */
export async function assertLocalNameFree(
  workspaceId: string,
  ownPath: string,
  parentPath: string,
  newName: string,
  isFolder: boolean
): Promise<void> {
  const ws = useWorkspaceStore.getState().workspaces.find((w) => w.id === workspaceId);
  const dir = ws?.folderHandles[parentPath];
  if (!dir) return;
  const newPath = parentPath ? `${parentPath}/${newName}` : newName;
  if (newPath.toLowerCase() === ownPath.toLowerCase()) return; // case-only rename of itself
  if (await existsIn(dir, newName)) throw new LocalNameTakenError(workspaceId, parentPath, newName, isFolder);
}

/** A free name next to the wanted one, e.g. "notes (2).md". */
export async function suggestFreeName(workspaceId: string, parentPath: string, name: string, isFolder: boolean): Promise<string> {
  const ws = useWorkspaceStore.getState().workspaces.find((w) => w.id === workspaceId);
  const dir = ws?.folderHandles[parentPath];
  return dir ? getUniqueName(dir, name, isFolder ? "folder" : "file") : name;
}

/** What's in the way: a Z-Note file or a folder can be renamed from here;
 *  any other kind of file can't. */
export function otherItem(err: LocalNameTakenError): { kind: "note"; id: string } | { kind: "folder" } | null {
  const { notes, workspaces } = useWorkspaceStore.getState();
  const path = err.parentPath ? `${err.parentPath}/${err.wantedName}` : err.wantedName;
  const lower = path.toLowerCase();
  const note = notes.find((n) => n.workspaceId === err.workspaceId && n.path.toLowerCase() === lower);
  if (note) return { kind: "note", id: note.id };
  const ws = workspaces.find((w) => w.id === err.workspaceId);
  if (ws && Object.keys(ws.folderHandles).some((p) => p.toLowerCase() === lower)) return { kind: "folder" };
  return null;
}

/** Renames the other local item out of the way (its own cloud copy, if it
 *  has one, follows as usual). */
export async function renameOtherLocal(
  err: LocalNameTakenError,
  newName: string,
  renameNote: (id: string, updates: { title?: string; path?: string }) => Promise<unknown>
): Promise<void> {
  const other = otherItem(err);
  if (!other) throw new Error("That file can't be renamed from Z-Note.");
  const otherPath = err.parentPath ? `${err.parentPath}/${err.wantedName}` : err.wantedName;
  const newPath = err.parentPath ? `${err.parentPath}/${newName}` : newName;
  await assertLocalNameFree(err.workspaceId, otherPath, err.parentPath, newName, other.kind === "folder");
  if (other.kind === "note") {
    await renameNote(other.id, { path: newPath, title: newName.replace(/\.[^./]+$/, "") });
  } else {
    const realPath = Object.keys(
      useWorkspaceStore.getState().workspaces.find((w) => w.id === err.workspaceId)?.folderHandles ?? {}
    ).find((p) => p.toLowerCase() === otherPath.toLowerCase()) ?? otherPath;
    const finalPath = await useWorkspaceStore
      .getState()
      .moveFolder({ workspaceId: err.workspaceId, path: realPath }, err.workspaceId, err.parentPath, newName);
    if (finalPath) await resyncAfterMove(err.workspaceId, realPath, err.workspaceId, finalPath, true);
  }
}

export interface RenameConflict {
  error: LocalNameTakenError;
  /** The item being renamed, for the dialog text. */
  currentName: string;
  suggestedThis: string;
  suggestedOther: string;
  canRenameOther: boolean;
  /** The item already using the name is a folder (else a file). */
  otherIsFolder: boolean;
  /** Renames this item to `name` instead (both copies). */
  renameThis: (name: string) => Promise<void>;
  /** Renames the other local item to `name`, then this one to the wanted name. */
  renameOther: (name: string) => Promise<void>;
}

export const useRenameConflictStore = create<{
  conflict: RenameConflict | null;
  open: (c: RenameConflict) => void;
  close: () => void;
}>((set) => ({
  conflict: null,
  open: (conflict) => set({ conflict }),
  close: () => set({ conflict: null }),
}));

/** Opens the "name already on this computer" question for a rename that
 *  hit LocalNameTakenError. `rename(name)` is the same rename, re-run. */
export async function askRenameConflict(
  err: LocalNameTakenError,
  currentName: string,
  rename: (name: string) => Promise<void>,
  renameNote: (id: string, updates: { title?: string; path?: string }) => Promise<unknown>
): Promise<void> {
  const [suggestedThis, suggestedOther] = await Promise.all([
    suggestFreeName(err.workspaceId, err.parentPath, err.wantedName, err.isFolder),
    suggestFreeName(err.workspaceId, err.parentPath, err.wantedName, otherItem(err)?.kind === "folder"),
  ]);
  useRenameConflictStore.getState().open({
    error: err,
    currentName,
    suggestedThis,
    suggestedOther,
    canRenameOther: otherItem(err) !== null,
    otherIsFolder: otherItem(err)?.kind === "folder",
    renameThis: (name) => rename(name),
    renameOther: async (name) => {
      await renameOtherLocal(err, name, renameNote);
      await rename(err.wantedName);
    },
  });
}
