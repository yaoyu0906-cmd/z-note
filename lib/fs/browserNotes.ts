/**
 * Files made with no folder open. There's no disk to write them to, so
 * they're kept in this browser (IndexedDB) until the person saves them to
 * a folder or the cloud. Without this they'd be gone on the next reload.
 */
import type { Note, NoteType } from "@/lib/types/note";

export interface BrowserNote {
  id: string;
  title: string;
  type: NoteType;
  content: string;
  createdAt: string;
  updatedAt: string;
}

const DB_NAME = "z-note-browser-notes";
const STORE_NAME = "notes";

/** Kept in this browser: not a file in a folder, the cloud or a share. */
export function isBrowserNote(note: Pick<Note, "id" | "workspaceId" | "hasLocalHandle">): boolean {
  return !note.workspaceId && !note.hasLocalHandle && /^(md|note|canvas)-\d/.test(note.id);
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE_NAME, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const req = work(tx.objectStore(STORE_NAME));
      // Only "complete" means it's really stored.
      tx.oncomplete = () => resolve(req.result as T);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const putBrowserNote = (note: BrowserNote) => run<void>("readwrite", (s) => s.put(note));
export const removeBrowserNote = (id: string) => run<void>("readwrite", (s) => s.delete(id));
export const listBrowserNotes = () => run<BrowserNote[]>("readonly", (s) => s.getAll());
