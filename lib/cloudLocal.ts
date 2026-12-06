import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useSyncStore } from "@/lib/store/useSyncStore";
import type { Note } from "@/lib/types/note";

/**
 * How a cloud item (cloud workspace key + path) relates to the local
 * folders open on this device. The rule the Cloud list follows:
 *  - renaming a cloud item that a local file/folder syncs to renames the
 *    local one too (the local rename then renames the cloud copy in place);
 *  - deleting it from the cloud NEVER deletes anything on this computer —
 *    the local copy just stops syncing.
 */
export interface LocalLink {
  workspaceId: string;
  /** The local note at this path (files only). */
  note: Note | null;
  /** A local folder exists at this path (folders only). */
  folderExists: boolean;
  /** The local item is synced, itself or through a synced parent folder. */
  synced: boolean;
  /** Synced only because a parent folder is synced. Deleting just the
   *  cloud copy wouldn't stick: the next save would upload it again. */
  coveredByParent: boolean;
}

export function findLocalLink(cloudKey: string, path: string): LocalLink | null {
  const { workspaces, notes } = useWorkspaceStore.getState();
  const ws = workspaces.find((w) => w.cloudKey === cloudKey);
  if (!ws) return null;
  const sync = useSyncStore.getState();
  const synced = sync.isSynced(ws.id, path);
  const own = !!sync.syncedEntries[`${ws.id}::${path}`];
  return {
    workspaceId: ws.id,
    note: notes.find((n) => n.workspaceId === ws.id && n.path === path) ?? null,
    folderExists: !!ws.folderHandles[path],
    synced,
    coveredByParent: synced && !own,
  };
}

/** Keeps a file's extension when it's renamed from the Cloud list, so
 *  "notes" for "todo.md" becomes "notes.md" and the file keeps its type. */
export function withSameExtension(oldName: string, newName: string): string {
  const ext = /\.[^./]+$/.exec(oldName)?.[0];
  if (!ext || newName.toLowerCase().endsWith(ext.toLowerCase())) return newName;
  return `${newName}${ext}`;
}
