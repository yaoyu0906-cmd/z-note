import { collabApi } from "@/lib/collab/api";
import { parseCollabNoteId, basename } from "@/lib/collab/ids";
import { parseCloudNoteId } from "@/lib/cloudNote";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useSyncStore } from "@/lib/store/useSyncStore";
import type { Note } from "@/lib/types/note";

/** Something that can be shared: a note, a folder, or an existing shared item. */
export type ShareTarget =
  | { kind: "note"; note: Note }
  | { kind: "folder"; workspaceId: string; path: string }
  | { kind: "cloud"; workspaceName: string; path: string; isFolder: boolean }
  | { kind: "resource"; resourceId: string; name: string; isFolder: boolean };

export interface ResolvedTarget {
  resourceId: string | null;
  name: string;
  isFolder: boolean;
  /** Not in the cloud yet — sharing it will create a cloud copy first. */
  needsCloudCopy: boolean;
  /** The owner's local workspace item, when it is one. */
  local: { workspaceId: string; path: string } | null;
  error: string | null;
}

/** Stable identity for a target (for effect dependencies). */
export function targetKey(target: ShareTarget): string {
  switch (target.kind) {
    case "note":
      return `note:${target.note.id}:${target.note.path}`;
    case "folder":
      return `folder:${target.workspaceId}:${target.path}`;
    case "cloud":
      return `cloud:${target.workspaceName}:${target.path}`;
    case "resource":
      return `resource:${target.resourceId}`;
  }
}

export function targetName(target: ShareTarget): string {
  switch (target.kind) {
    case "note":
      return target.note.title;
    case "folder":
    case "cloud":
      return basename(target.path);
    case "resource":
      return target.name;
  }
}

/** The cloud key the workspace syncs under (not its folder name). */
function workspaceName(workspaceId: string): string | null {
  return useWorkspaceStore.getState().workspaces.find((w) => w.id === workspaceId)?.cloudKey ?? null;
}

const NOT_LINKED = "This folder isn't connected to your cloud files yet. Answer the cloud prompt (or reload), then try again.";

/**
 * Finds the shared file/folder row behind a target. With `create`, a local
 * note or folder that isn't in the cloud yet is synced first — sharing is
 * account-based, so the item has to exist in the owner's cloud copy.
 */
export async function resolveShareTarget(target: ShareTarget, create: boolean): Promise<ResolvedTarget> {
  const base = { name: targetName(target), needsCloudCopy: false, local: null, error: null };

  if (target.kind === "resource") return { ...base, resourceId: target.resourceId, isFolder: target.isFolder };

  if (target.kind === "cloud") {
    const row = await collabApi.lookup(target.workspaceName, target.path);
    return { ...base, resourceId: row?.id ?? null, isFolder: target.isFolder, error: row ? null : "This item is no longer in the cloud." };
  }

  if (target.kind === "note") {
    const { note } = target;
    const shared = parseCollabNoteId(note.id);
    if (shared) return { ...base, resourceId: shared, isFolder: false };
    const cloud = parseCloudNoteId(note.id);
    if (cloud) {
      const row = await collabApi.lookup(cloud.workspaceName, cloud.path);
      return { ...base, resourceId: row?.id ?? null, isFolder: false };
    }
    if (!note.workspaceId) {
      return { ...base, resourceId: null, isFolder: false, error: "Save this note into a workspace folder before sharing it." };
    }
    const wsName = workspaceName(note.workspaceId);
    if (!wsName) return { ...base, resourceId: null, isFolder: false, error: NOT_LINKED };
    const local = { workspaceId: note.workspaceId, path: note.path };
    let row = await collabApi.lookup(wsName, note.path);
    if (!row && create) {
      await useSyncStore.getState().syncFile(note.workspaceId, note);
      row = await collabApi.lookup(wsName, note.path);
      if (!row) return { ...base, resourceId: null, isFolder: false, local, error: useSyncStore.getState().quotaMessage ?? "Couldn't create a cloud copy to share." };
    }
    return { ...base, resourceId: row?.id ?? null, isFolder: false, needsCloudCopy: !row, local };
  }

  // folder
  const ws = useWorkspaceStore.getState().workspaces.find((w) => w.id === target.workspaceId);
  if (!ws) return { ...base, resourceId: null, isFolder: true, error: "This folder's workspace isn't open." };
  const wsName = ws.cloudKey;
  if (!wsName) return { ...base, resourceId: null, isFolder: true, error: NOT_LINKED };
  const local = { workspaceId: target.workspaceId, path: target.path };
  let row = await collabApi.lookup(wsName, target.path);
  if (!row && create) {
    await useSyncStore.getState().syncFolder(target.workspaceId, target.path);
    row = await collabApi.lookup(wsName, target.path);
    if (!row) return { ...base, resourceId: null, isFolder: true, local, error: useSyncStore.getState().quotaMessage ?? "Couldn't create a cloud copy to share." };
  }
  return { ...base, resourceId: row?.id ?? null, isFolder: true, needsCloudCopy: !row, local };
}
