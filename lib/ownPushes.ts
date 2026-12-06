/**
 * Remembers the content this device recently pushed to the cloud for each
 * note, so a realtime update that is really just the echo of our own save
 * can be recognised and ignored (see useCloudRealtime). Recorded BEFORE
 * the request is sent, because the realtime event can arrive ahead of the
 * request's own response. A handful of entries per note is plenty — an
 * echo only ever trails the save that caused it by a moment.
 */
const MAX_REMEMBERED = 8;
const recent = new Map<string, string[]>();

export function rememberOwnPush(noteId: string, content: string): void {
  const list = recent.get(noteId) ?? [];
  list.push(content);
  if (list.length > MAX_REMEMBERED) list.shift();
  recent.set(noteId, list);
}

export function isOwnPush(noteId: string, content: string): boolean {
  return recent.get(noteId)?.includes(content) ?? false;
}
