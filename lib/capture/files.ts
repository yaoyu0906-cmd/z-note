import { getOrCreateNestedDirectory, getUniqueName, createFile, writeFile } from "@/lib/fs/fileSystemAccess";

function splitPath(path: string): { folder: string; name: string } {
  const idx = path.lastIndexOf("/");
  return idx === -1 ? { folder: "", name: path } : { folder: path.slice(0, idx), name: path.slice(idx + 1) };
}

/**
 * Opens `path` (relative to `root`) if it already exists, without touching
 * what's in it. Otherwise creates any missing folders and the file, and
 * writes `initialContent`. Used by Daily Note and To-do, which must never
 * blank a file that exists on disk.
 */
export async function ensureFile(
  root: FileSystemDirectoryHandle,
  path: string,
  initialContent: string
): Promise<{ handle: FileSystemFileHandle; created: boolean }> {
  const { folder, name } = splitPath(path);
  const dir = await getOrCreateNestedDirectory(root, folder);
  try {
    return { handle: await dir.getFileHandle(name), created: false };
  } catch (err) {
    // Only "not there" means create it; anything else (no permission, a
    // folder with that name) must not be papered over.
    if (!(err instanceof DOMException && err.name === "NotFoundError")) throw err;
  }
  const handle = await createFile(dir, name);
  await writeFile(handle, initialContent);
  return { handle, created: true };
}

/**
 * Writes a new file `<folder>/<baseName>.<ext>`, picking " (2)", " (3)"…
 * when the name is taken, so an existing file is never overwritten.
 * Returns the path relative to `root`.
 */
export async function writeUniqueFile(
  root: FileSystemDirectoryHandle,
  folder: string,
  baseName: string,
  ext: string,
  content: string
): Promise<{ handle: FileSystemFileHandle; path: string }> {
  const dir = await getOrCreateNestedDirectory(root, folder);
  const name = await getUniqueName(dir, `${baseName}.${ext}`, "file");
  const handle = await createFile(dir, name);
  await writeFile(handle, content);
  return { handle, path: folder ? `${folder}/${name}` : name };
}
