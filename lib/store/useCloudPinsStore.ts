import { create } from "zustand";
import type { Note, NoteType } from "@/lib/types/note";

/**
 * Favorites and Recent for notes that aren't files in an open folder:
 * your cloud files and notes shared with you. They're listed in the same
 * Favorites / Recent sections as local files. Local favorites live in the
 * folder's own settings; these are remembered in this browser, per
 * account. Recent itself is the shared recentNoteIds list; this only
 * remembers each item's name and type so it can be listed without
 * loading it.
 */
export interface PinnedItem {
  id: string;
  title: string;
  type: NoteType;
}

interface CloudPinsState {
  userId: string | null;
  favorites: PinnedItem[];
  known: Record<string, PinnedItem>;
  load: (userId: string | null) => void;
  remember: (item: PinnedItem) => void;
  toggleFavorite: (item: PinnedItem) => void;
  /** After a rename/move: the item has a new id (and maybe name). */
  rename: (oldId: string, item: PinnedItem) => void;
  /** After a delete, or losing access. */
  forget: (isGone: (id: string) => boolean) => void;
}

const key = (userId: string) => `z-note-cloud-pins:${userId}`;

function save(state: CloudPinsState) {
  if (!state.userId) return;
  try {
    localStorage.setItem(key(state.userId), JSON.stringify({ favorites: state.favorites, known: state.known }));
  } catch {
    // Storage blocked or full: favorites just aren't remembered.
  }
}

export const useCloudPinsStore = create<CloudPinsState>((set, get) => ({
  userId: null,
  favorites: [],
  known: {},

  load: (userId) => {
    if (get().userId === userId) return;
    if (!userId) {
      set({ userId: null, favorites: [], known: {} });
      return;
    }
    let saved: { favorites?: PinnedItem[]; known?: Record<string, PinnedItem> } = {};
    try {
      saved = JSON.parse(localStorage.getItem(key(userId)) ?? "{}");
    } catch {
      saved = {};
    }
    set({ userId, favorites: saved.favorites ?? [], known: saved.known ?? {} });
  },

  remember: (item) => {
    const prev = get().known[item.id];
    if (prev && prev.title === item.title && prev.type === item.type) return;
    set((s) => ({
      known: { ...s.known, [item.id]: item },
      favorites: s.favorites.map((f) => (f.id === item.id ? item : f)),
    }));
    save(get());
  },

  toggleFavorite: (item) => {
    set((s) => ({
      favorites: s.favorites.some((f) => f.id === item.id)
        ? s.favorites.filter((f) => f.id !== item.id)
        : [...s.favorites, item],
      known: { ...s.known, [item.id]: item },
    }));
    save(get());
  },

  rename: (oldId, item) => {
    if (!get().known[oldId] && !get().favorites.some((f) => f.id === oldId)) return;
    set((s) => {
      const known = { ...s.known };
      delete known[oldId];
      known[item.id] = item;
      return { known, favorites: s.favorites.map((f) => (f.id === oldId ? item : f)) };
    });
    save(get());
  },

  forget: (isGone) => {
    set((s) => ({
      favorites: s.favorites.filter((f) => !isGone(f.id)),
      known: Object.fromEntries(Object.entries(s.known).filter(([id]) => !isGone(id))),
    }));
    save(get());
  },
}));

/** A list row for an item that isn't a loaded local note. */
export function pinnedNote(item: PinnedItem): Note {
  const now = new Date(0).toISOString();
  return {
    id: item.id,
    title: item.title,
    type: item.type,
    path: item.title,
    tagIds: [],
    isFavorite: false,
    createdAt: now,
    updatedAt: now,
    hasLocalHandle: false,
  };
}
