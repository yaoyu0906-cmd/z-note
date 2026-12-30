import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useDraftStore } from "@/lib/store/useDraftStore";
import { useActiveEditorStore } from "@/lib/store/useActiveEditorStore";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { createFile, getOrCreateNestedDirectory, getUniqueName, writeFile } from "@/lib/fs/fileSystemAccess";
import { isBrowserNote } from "@/lib/fs/browserNotes";
import { buildCloudNoteId } from "@/lib/cloudNote";
import { createCloudFile, freeCloudPath, pushFileEntry } from "@/lib/sync";
import { notifyCloudListChanged } from "@/lib/cloudListEvents";
import { carryOver } from "@/lib/useRenameNote";
import type { Note } from "@/lib/types/note";

/** The note's text right now, including what's still being typed. */
async function currentText(noteId: string): Promise<string> {
  await useActiveEditorStore.getState().saveFns[noteId]?.();
  return useDraftStore.getState().getDraft(noteId) ?? useWorkspaceStore.getState().noteContents[noteId] ?? "";
}

/** The note's new address takes over; the browser copy goes last, once
 *  the text is safely somewhere else. */
async function finish(note: Note, newId: string, title: string, text: string) {
  useWorkspaceStore.getState().setNoteContent(newId, text);
  carryOver(note.id, newId, title);
  useDraftStore.getState().markSnapshotSaved(newId, text);
  await useWorkspaceStore.getState().dropBrowserNote(note.id);
}

function find(noteId: string): Note | undefined {
  return useWorkspaceStore.getState().notes.find((n) => n.id === noteId && isBrowserNote(n));
}

/** Moves a file that's kept in this browser into an open folder. A taken
 *  name becomes "name (2)". Resolves to its new id, or null if it couldn't
 *  be written (then the browser copy stays as it was). */
export async function saveBrowserNoteToFolder(
  noteId: string,
  workspaceId: string,
  folderPath: string
): Promise<string | null> {
  const note = find(noteId);
  const entry = useWorkspaceStore.getState().workspaces.find((w) => w.id === workspaceId);
  if (!note || !entry) return null;
  let made: { dir: FileSystemDirectoryHandle; name: string } | null = null;
  try {
    const text = await currentText(noteId);
    const dir = entry.folderHandles[folderPath] ?? (await getOrCreateNestedDirectory(entry.dirHandle, folderPath));
    const name = await getUniqueName(dir, note.path, "file");
    const handle = await createFile(dir, name);
    made = { dir, name };
    await writeFile(handle, text);
    const path = folderPath ? `${folderPath}/${name}` : name;
    const newId = `${workspaceId}::${path}`;
    useWorkspaceStore.getState().registerFileHandle(newId, handle);
    await useWorkspaceStore.getState().refreshWorkspace(workspaceId);
    await finish(note, newId, name.replace(/\.[^.]+$/, ""), text);
    return newId;
  } catch (err) {
    console.error("Couldn't save the file to the folder.", err);
    // Don't leave an empty file behind.
    if (made) await made.dir.removeEntry(made.name).catch(() => undefined);
    return null;
  }
}

/** The same, into the cloud. Resolves to its new id; throws when it
 *  couldn't be saved. */
export async function saveBrowserNoteToCloud(noteId: string, group: string, folderPath: string): Promise<string | null> {
  const note = find(noteId);
  const userId = useAuthStore.getState().user?.id;
  if (!note || !userId) return null;
  const text = await currentText(noteId);
  const path = await freeCloudPath(userId, group, folderPath ? `${folderPath}/${note.path}` : note.path);
  await createCloudFile(userId, group, path, note.type);
  await pushFileEntry(userId, group, path, note.type, text);
  const newId = buildCloudNoteId(group, path);
  await finish(note, newId, path.split("/").pop()!.replace(/\.[^.]+$/, ""), text);
  notifyCloudListChanged();
  return newId;
}

/** Hands the file to the browser's own download, for browsers that can't
 *  open folders. The kept copy stays. */
export async function downloadBrowserNote(noteId: string) {
  const note = find(noteId);
  if (!note) return;
  const url = URL.createObjectURL(new Blob([await currentText(noteId)], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = note.path;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
