/**
 * Test-only in-memory stand-in for a File System Access directory handle.
 * Implements just what lib/fs/fileSystemAccess.ts and lib/capture/files.ts use.
 */

type FakeDir = { kind: "directory"; name: string; entries: Map<string, FakeDir | FakeFile> };
type FakeFile = { kind: "file"; name: string; content: string };

const notFound = () => new DOMException("A requested file or directory could not be found.", "NotFoundError");

function fileHandle(file: FakeFile) {
  return {
    kind: "file" as const,
    name: file.name,
    async getFile() {
      return { async text() { return file.content; } };
    },
    async createWritable() {
      let next = "";
      return {
        async write(s: string) { next += s; },
        async close() { file.content = next; },
      };
    },
  };
}

function dirHandle(dir: FakeDir): FileSystemDirectoryHandle {
  const h = {
    kind: "directory" as const,
    name: dir.name,
    async getDirectoryHandle(name: string, opts?: { create?: boolean }) {
      let e = dir.entries.get(name);
      if (!e) {
        if (!opts?.create) throw notFound();
        e = { kind: "directory", name, entries: new Map() };
        dir.entries.set(name, e);
      }
      if (e.kind !== "directory") throw new DOMException("Not a folder", "TypeMismatchError");
      return dirHandle(e);
    },
    async getFileHandle(name: string, opts?: { create?: boolean }) {
      let e = dir.entries.get(name);
      if (!e) {
        if (!opts?.create) throw notFound();
        e = { kind: "file", name, content: "" };
        dir.entries.set(name, e);
      }
      if (e.kind !== "file") throw new DOMException("Not a file", "TypeMismatchError");
      return fileHandle(e);
    },
    async removeEntry(name: string) {
      if (!dir.entries.delete(name)) throw notFound();
    },
    __fake: dir,
  };
  return h as unknown as FileSystemDirectoryHandle;
}

export function fakeRoot(): FileSystemDirectoryHandle {
  return dirHandle({ kind: "directory", name: "root", entries: new Map() });
}

export function readFake(root: FileSystemDirectoryHandle, path: string): string | undefined {
  let dir = (root as unknown as { __fake: FakeDir }).__fake;
  const parts = path.split("/");
  const last = parts.pop()!;
  for (const p of parts) {
    const e = dir.entries.get(p);
    if (!e || e.kind !== "directory") return undefined;
    dir = e;
  }
  const f = dir.entries.get(last);
  return f && f.kind === "file" ? f.content : undefined;
}
