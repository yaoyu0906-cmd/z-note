import { useAuthStore } from "@/lib/store/useAuthStore";
import { newCloudKey, useCloudWorkspaceStore } from "@/lib/store/useCloudWorkspaceStore";
import { createCloudFile, createCloudFolder, fetchAllCloudEntries, freeCloudPath } from "@/lib/sync";
import { notifyCloudListChanged } from "@/lib/cloudListEvents";
import { buildCloudNoteId } from "@/lib/cloudNote";
import { withTypeExtension } from "@/lib/fileName";
import { FIRST_CLOUD_GROUP } from "@/lib/newFilePlace";
import type { NoteFileType } from "@/lib/fs/fileSystemAccess";

/** Every folder in each cloud group ("" is the group itself), including
 *  the ones only known from a file's path. */
export function cloudFolders(entries: { workspaceName: string; path: string; isFolder: boolean }[]): Record<string, string[]> {
  const groups: Record<string, Set<string>> = {};
  for (const e of entries) {
    const folders = (groups[e.workspaceName] ??= new Set([""]));
    const parts = e.path.split("/");
    const upTo = e.isFolder ? parts.length : parts.length - 1;
    for (let i = 1; i <= upTo; i++) folders.add(parts.slice(0, i).join("/"));
  }
  return Object.fromEntries(Object.entries(groups).map(([key, set]) => [key, [...set].sort((a, b) => a.localeCompare(b))]));
}

/** The group to put something in when none is known: the first one there
 *  is (asked from the cloud, the list may not have loaded), else a new one. */
export async function someCloudGroup(userId: string): Promise<string> {
  const first = Object.keys(cloudFolders(await fetchAllCloudEntries(userId)))[0];
  if (first) return first;
  const fresh = newCloudKey(crypto.randomUUID());
  await useCloudWorkspaceStore.getState().renameGroup(fresh, FIRST_CLOUD_GROUP);
  return fresh;
}

const join = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);

/** Makes a file in the cloud and resolves to its note id. A taken name
 *  becomes "name (2)", like new files on this computer. */
export async function newCloudFile(group: string | null, folderPath: string, name: string, type: NoteFileType): Promise<string> {
  const userId = useAuthStore.getState().user?.id;
  if (!userId) throw new Error("Not signed in.");
  const key = group ?? (await someCloudGroup(userId));
  // The extension is what tells every other part of the app (and other
  // devices) what kind of file it is, so it's always added.
  const path = await freeCloudPath(userId, key, join(folderPath, withTypeExtension(name, type)));
  await createCloudFile(userId, key, path, type);
  notifyCloudListChanged();
  return buildCloudNoteId(key, path);
}

export async function newCloudFolder(group: string | null, parentPath: string, name: string): Promise<void> {
  const userId = useAuthStore.getState().user?.id;
  if (!userId) throw new Error("Not signed in.");
  await createCloudFolder(userId, group ?? (await someCloudGroup(userId)), join(parentPath, name));
  notifyCloudListChanged();
}
