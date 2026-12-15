/**
 * Trash for files in an open folder. The browser can't send files to the
 * Windows Recycle Bin, so a deleted file or folder is moved into a hidden
 * `.z-note-trash` folder inside the notes folder instead, and kept for 30
 * days. Z-Note never lists, searches or syncs that folder.
 *
 *   .z-note-trash/<batch id>/info.json   where it was, when, its tags
 *   .z-note-trash/<batch id>/item/<name> the file or folder itself
 */

export const LOCAL_TRASH_DIR = ".z-note-trash";
export const LOCAL_TRASH_DAYS = 30;
const INFO = "info.json";
const ITEM = "item";

export interface LocalTrashInfo {
  /** Where it was, relative to the notes folder. */
  path: string;
  isFolder: boolean;
  deletedAt: string;
  /** Tags and favorites it had, put back on restore. Paths as above. */
  noteTags: Record<string, string[]>;
  favorites: string[];
  favoriteFolders: string[];
}

export interface LocalTrashItem extends LocalTrashInfo {
  batchId: string;
  /** Files inside, for a folder. */
  fileCount: number;
}

type Dir = FileSystemDirectoryHandle;

function split(path: string): { parent: string[]; name: string } {
  const parts = path.split("/").filter(Boolean);
  return { parent: parts.slice(0, -1), name: parts[parts.length - 1] ?? "" };
}

async function dirAt(root: Dir, parts: string[], create: boolean): Promise<Dir> {
  let dir = root;
  for (const p of parts) dir = await dir.getDirectoryHandle(p, { create });
  return dir;
}

async function* entries(dir: Dir): AsyncGenerator<[string, FileSystemHandle]> {
  // @ts-expect-error - async iterator typing varies by TS lib version
  for await (const entry of dir.entries()) yield entry as [string, FileSystemHandle];
}

/** Copies a file or folder (everything in it, any kind of file) into `dest`. */
async function copyInto(src: FileSystemHandle, dest: Dir, name: string): Promise<void> {
  if (src.kind === "file") {
    const file = await (src as FileSystemFileHandle).getFile();
    const out = await dest.getFileHandle(name, { create: true });
    const w = await out.createWritable();
    await w.write(file);
    await w.close();
    return;
  }
  const sub = await dest.getDirectoryHandle(name, { create: true });
  for await (const [childName, child] of entries(src as Dir)) await copyInto(child, sub, childName);
}

async function countFiles(dir: Dir): Promise<number> {
  let n = 0;
  for await (const [, child] of entries(dir)) n += child.kind === "file" ? 1 : await countFiles(child as Dir);
  return n;
}

/** Something already at `name` in `dir`? Windows and macOS ignore case. */
async function nameTaken(dir: Dir, name: string): Promise<boolean> {
  const lower = name.toLowerCase();
  for await (const [existing] of entries(dir)) if (existing.toLowerCase() === lower) return true;
  return false;
}

async function readInfo(batch: Dir): Promise<LocalTrashInfo | null> {
  try {
    const text = await (await (await batch.getFileHandle(INFO)).getFile()).text();
    const info = JSON.parse(text) as LocalTrashInfo;
    return typeof info.path === "string" && info.path ? info : null;
  } catch {
    return null;
  }
}

async function trashDir(root: Dir, create: boolean): Promise<Dir | null> {
  try {
    return await root.getDirectoryHandle(LOCAL_TRASH_DIR, { create });
  } catch {
    return null;
  }
}

/**
 * Moves a file or folder into the trash. The original is only removed
 * once the copy is complete, so a failure part-way leaves it where it was.
 */
export async function moveToLocalTrash(
  root: Dir,
  info: Omit<LocalTrashInfo, "deletedAt">
): Promise<void> {
  const { parent, name } = split(info.path);
  const parentDir = await dirAt(root, parent, false);
  const src = info.isFolder ? await parentDir.getDirectoryHandle(name) : await parentDir.getFileHandle(name);

  const trash = (await trashDir(root, true))!;
  const batchId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const batch = await trash.getDirectoryHandle(batchId, { create: true });
  try {
    await copyInto(src, await batch.getDirectoryHandle(ITEM, { create: true }), name);
    const out = await batch.getFileHandle(INFO, { create: true });
    const w = await out.createWritable();
    await w.write(JSON.stringify({ ...info, deletedAt: new Date().toISOString() } satisfies LocalTrashInfo));
    await w.close();
  } catch (err) {
    await trash.removeEntry(batchId, { recursive: true }).catch(() => undefined);
    throw err;
  }
  await parentDir.removeEntry(name, { recursive: info.isFolder });
}

/** What's in the trash, newest first. Items past 30 days are removed. */
export async function listLocalTrash(root: Dir): Promise<LocalTrashItem[]> {
  const trash = await trashDir(root, false);
  if (!trash) return [];
  const cutoff = Date.now() - LOCAL_TRASH_DAYS * 24 * 60 * 60 * 1000;
  const items: LocalTrashItem[] = [];
  const expired: string[] = [];
  for await (const [batchId, handle] of entries(trash)) {
    if (handle.kind !== "directory") continue;
    const batch = handle as Dir;
    const info = await readInfo(batch);
    if (!info) continue; // not ours, or half-written: leave it alone
    if (new Date(info.deletedAt).getTime() < cutoff) {
      expired.push(batchId);
      continue;
    }
    let fileCount = 1;
    if (info.isFolder) {
      try {
        const item = await batch.getDirectoryHandle(ITEM);
        fileCount = await countFiles(await item.getDirectoryHandle(split(info.path).name));
      } catch {
        fileCount = 0;
      }
    }
    items.push({ ...info, batchId, fileCount });
  }
  for (const id of expired) await trash.removeEntry(id, { recursive: true }).catch(() => undefined);
  return items.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

/**
 * Puts an item back where it was (its folders are made again if they're
 * gone). Returns the item's info, or a message saying why it can't.
 */
export async function restoreLocalTrash(
  root: Dir,
  batchId: string
): Promise<{ info: LocalTrashInfo } | { problem: string }> {
  const trash = await trashDir(root, false);
  const batch = trash ? await trash.getDirectoryHandle(batchId).catch(() => null) : null;
  const info = batch ? await readInfo(batch) : null;
  if (!trash || !batch || !info) return { problem: "It's no longer in the trash." };

  const { parent, name } = split(info.path);
  const parentDir = await dirAt(root, parent, true);
  if (await nameTaken(parentDir, name)) {
    return {
      problem: `Something called “${name}” is already in ${parent.length ? parent.join("/") : "the top folder"}. Rename or move it, then try again.`,
    };
  }
  const item = await batch.getDirectoryHandle(ITEM);
  const src = info.isFolder ? await item.getDirectoryHandle(name) : await item.getFileHandle(name);
  await copyInto(src, parentDir, name);
  await trash.removeEntry(batchId, { recursive: true });
  return { info };
}

/** Deletes one item for good, or (null) empties the trash. */
export async function deleteLocalTrash(root: Dir, batchId: string | null): Promise<void> {
  if (batchId === null) {
    await root.removeEntry(LOCAL_TRASH_DIR, { recursive: true }).catch((err: unknown) => {
      if ((err as { name?: string })?.name !== "NotFoundError") throw err;
    });
    return;
  }
  const trash = await trashDir(root, false);
  await trash?.removeEntry(batchId, { recursive: true });
}
