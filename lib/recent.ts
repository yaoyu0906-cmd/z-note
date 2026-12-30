import type { NoteType } from "@/lib/types/note";

/** Recent, on the home page: what was opened in the last week, 3 at most.
 *  Remembered in this browser. */
export interface RecentItem {
  id: string;
  title: string;
  type: NoteType;
  openedAt: number;
}

const WEEK = 7 * 24 * 60 * 60 * 1000;
const SHOWN = 3;
/** More than are shown, so a deleted file leaves no gap. */
const KEPT = 20;
const KEY = "z-note-recent";

export function addRecent(list: RecentItem[], item: Omit<RecentItem, "openedAt">, now = Date.now()): RecentItem[] {
  const { id, title, type } = item;
  return [{ id, title, type, openedAt: now }, ...list.filter((r) => r.id !== id)].slice(0, KEPT);
}

export function renameRecent(list: RecentItem[], oldId: string, newId: string, title?: string): RecentItem[] {
  return list.map((r) => (r.id === oldId ? { ...r, id: newId, title: title ?? r.title } : r));
}

/** `find` gives the item as it is now, or null when it can't be opened
 *  (deleted, its folder isn't open, another account's). */
export function visibleRecent(
  list: RecentItem[],
  find: (item: RecentItem) => RecentItem | null,
  now = Date.now()
): RecentItem[] {
  return list
    .filter((r) => now - r.openedAt < WEEK)
    .map(find)
    .filter((r): r is RecentItem => r !== null)
    .slice(0, SHOWN);
}

export function loadRecent(): RecentItem[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((r) => typeof r?.id === "string" && typeof r?.openedAt === "number") : [];
  } catch {
    return [];
  }
}

export function saveRecent(list: RecentItem[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Storage blocked or full: Recent just isn't remembered.
  }
}
