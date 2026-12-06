/**
 * Note ids for files someone else shared with you. Mirrors the existing
 * `cloud::<workspace>::<path>` scheme in lib/cloudNote.ts — just keyed by
 * the shared file's row id, since a recipient has no workspace of their
 * own for it. The same editors render these notes; only where their
 * content comes from (and where saves go) differs.
 */
const PREFIX = "collab::";

export function buildCollabNoteId(fileId: string): string {
  return `${PREFIX}${fileId}`;
}

export function isCollabNoteId(id: string): boolean {
  return id.startsWith(PREFIX);
}

export function parseCollabNoteId(id: string): string | null {
  return isCollabNoteId(id) ? id.slice(PREFIX.length) : null;
}

export function titleFromPath(path: string): string {
  const name = path.split("/").pop() ?? path;
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

export function basename(path: string): string {
  return path.split("/").pop() ?? path;
}
