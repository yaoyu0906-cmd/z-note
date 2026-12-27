/**
 * Test-only File System Access handles backed by a real folder on disk, so
 * tests see exactly the bytes a move or copy leaves behind.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const notFound = () => new DOMException("A requested file or directory could not be found.", "NotFoundError");

/** Set to a file name to make writing that file fail (disk full, no permission). */
export const failWriting = { name: null as string | null };

function fileHandle(p: string) {
  return {
    kind: "file" as const,
    name: path.basename(p),
    async getFile() {
      return new File([new Uint8Array(fs.readFileSync(p))], path.basename(p));
    },
    async createWritable() {
      const parts: Uint8Array[] = [];
      return {
        async write(data: string | Blob) {
          if (failWriting.name === path.basename(p)) throw new DOMException("Disk full", "QuotaExceededError");
          parts.push(typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(await data.arrayBuffer()));
        },
        async close() {
          fs.writeFileSync(p, Buffer.concat(parts));
        },
      };
    },
  };
}

function dirHandle(p: string): FileSystemDirectoryHandle {
  const h = {
    kind: "directory" as const,
    name: path.basename(p),
    async *entries() {
      for (const e of fs.readdirSync(p, { withFileTypes: true })) {
        const child = path.join(p, e.name);
        yield [e.name, e.isDirectory() ? dirHandle(child) : fileHandle(child)];
      }
    },
    async getDirectoryHandle(name: string, opts?: { create?: boolean }) {
      const child = path.join(p, name);
      if (!fs.existsSync(child)) {
        if (!opts?.create) throw notFound();
        fs.mkdirSync(child);
      }
      if (!fs.statSync(child).isDirectory()) throw new DOMException("Not a folder", "TypeMismatchError");
      return dirHandle(child);
    },
    async getFileHandle(name: string, opts?: { create?: boolean }) {
      const child = path.join(p, name);
      if (!fs.existsSync(child)) {
        if (!opts?.create) throw notFound();
        fs.writeFileSync(child, "");
      }
      if (!fs.statSync(child).isFile()) throw new DOMException("Not a file", "TypeMismatchError");
      return fileHandle(child);
    },
    async removeEntry(name: string, opts?: { recursive?: boolean }) {
      const child = path.join(p, name);
      if (!fs.existsSync(child)) throw notFound();
      fs.rmSync(child, { recursive: !!opts?.recursive });
    },
  };
  return h as unknown as FileSystemDirectoryHandle;
}

/** A fresh temporary folder holding `files` (path -> bytes). */
export function diskRoot(files: Record<string, Uint8Array | string>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "z-note-test-"));
  for (const [rel, data] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), data);
  }
  return {
    handle: dirHandle(root),
    read: (rel: string) => (fs.existsSync(path.join(root, rel)) ? new Uint8Array(fs.readFileSync(path.join(root, rel))) : null),
    list(): string[] {
      const walk = (dir: string): string[] =>
        fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
          const p = path.join(dir, e.name);
          return e.isDirectory() ? walk(p) : [path.relative(root, p).split(path.sep).join("/")];
        });
      return walk(root).filter((p) => p !== ".z-note-meta.json").sort();
    },
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}
