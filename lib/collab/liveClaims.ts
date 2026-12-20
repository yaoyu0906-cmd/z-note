/**
 * Which editor holds the live collaboration session for a shared file.
 *
 * A shared note open in both split panes must use ONE live connection:
 * the realtime client hands back the same channel when a topic is joined
 * twice, so two sessions would fight over it and closing either pane would
 * cut the other off. The first editor to claim a file runs the session;
 * the other waits and takes over when the claim is released (its pane
 * stays in step meanwhile through the same-note split sync).
 */

const holders = new Map<string, symbol>();
const listeners = new Set<() => void>();
// The holder's running session, so the other pane can save through it,
// follow its read-only state and pause its own cloud updates.
const sessions = new Map<string, object>();
const sessionListeners = new Set<() => void>();

/** True if `owner` now holds (or already held) the claim on `fileId`. */
export function claimLive(fileId: string, owner: symbol): boolean {
  const current = holders.get(fileId);
  if (current && current !== owner) return false;
  holders.set(fileId, owner);
  return true;
}

/** Gives the claim up. Does nothing unless `owner` holds it. */
export function releaseLive(fileId: string, owner: symbol): void {
  if (holders.get(fileId) !== owner) return;
  holders.delete(fileId);
  if (sessions.delete(fileId)) for (const l of [...sessionListeners]) l();
  for (const l of [...listeners]) l();
}

/** Publishes the session the holder runs. Ignored from anyone else. */
export function setLiveSession(fileId: string, owner: symbol, session: object): void {
  if (holders.get(fileId) !== owner || sessions.get(fileId) === session) return;
  sessions.set(fileId, session);
  for (const l of [...sessionListeners]) l();
}

/** The session running for `fileId` in whichever pane holds it, or null. */
export function liveSession<T extends object = object>(fileId: string): T | null {
  return (sessions.get(fileId) as T | undefined) ?? null;
}

/** Called whenever a file's live session appears or goes away. */
export function subscribeLiveSessions(listener: () => void): () => void {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

/** Called after every release, so a waiting editor can try again. */
export function subscribeLive(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
