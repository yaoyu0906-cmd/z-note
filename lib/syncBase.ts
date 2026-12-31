/**
 * Remembers, per synced file, a fingerprint of the content that was last
 * known to be the same locally and in the cloud (after a push or a pull).
 * Opening a synced file compares both sides against it to tell
 *  - only the cloud changed  -> safe to load the cloud version,
 *  - only this device changed -> safe to upload,
 *  - both changed             -> ask before overwriting either.
 * Only a short hash is stored (in this browser's localStorage), never the
 * content itself.
 */

const PREFIX = "znote:syncbase:";

export function contentHash(text: string): string {
  // FNV-1a, 32-bit — plenty to tell "same" from "changed".
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(16)}:${text.length}`;
}

function key(userId: string, cloudKey: string, path: string): string {
  return `${PREFIX}${userId}:${cloudKey}::${path}`;
}

export function getSyncBase(userId: string, cloudKey: string, path: string): string | null {
  try {
    return localStorage.getItem(key(userId, cloudKey, path));
  } catch {
    return null;
  }
}

/** A synced file or folder got a new path: its fingerprints go along.
 *  Without them, older text here could win over newer text in the cloud. */
export function moveSyncBases(
  userId: string,
  from: { cloudKey: string; path: string },
  to: { cloudKey: string; path: string },
  isFolder: boolean
): void {
  try {
    const old = key(userId, from.cloudKey, from.path);
    const keys = Object.keys(localStorage).filter((k) => k === old || (isFolder && k.startsWith(`${old}/`)));
    for (const k of keys) {
      const value = localStorage.getItem(k)!;
      localStorage.removeItem(k);
      localStorage.setItem(key(userId, to.cloudKey, to.path) + k.slice(old.length), value);
    }
  } catch {
    // Storage blocked: as in setSyncBase.
  }
}

export function setSyncBase(userId: string, cloudKey: string, path: string, content: string): void {
  try {
    localStorage.setItem(key(userId, cloudKey, path), contentHash(content));
  } catch {
    // Storage full or blocked: conflicts are then just decided by timestamps.
  }
}
