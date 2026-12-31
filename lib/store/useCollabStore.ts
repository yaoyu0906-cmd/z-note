import { create } from "zustand";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { collabApi, CollabError, type SharedByMeItem, type SharedWithMeItem, type Permission } from "@/lib/collab/api";
import { useCollabPrefs } from "@/lib/collab/colors";

export interface CollabNotification {
  id: string;
  type: "invite" | "removed" | "permission_changed" | "ownership_transferred";
  resource_id: string | null;
  resource_name: string;
  resource_type: "file" | "folder";
  file_type: string | null;
  permission: Permission | null;
  read: boolean;
  created_at: string;
  actor: { display_name: string; avatar_url: string | null } | null;
}

/**
 * Account-level collaboration state: what's shared with/by me (the Shared
 * sidebar section) and the Inbox. Kept live through realtime on the
 * `shares` and `notifications` tables; every editor session also listens
 * here (via `accessTick`) to re-check its own access the moment something
 * changes, instead of waiting for its periodic check.
 */
interface ItemMove {
  fromKey: string;
  oldPath: string;
  toKey: string;
  newPath: string;
  isFolder: boolean;
}

/** Where a path is after the move, or null if the move isn't about it. */
function movedTo(m: ItemMove, cloudKey: string, path: string): string | null {
  if (cloudKey !== m.fromKey) return null;
  if (path === m.oldPath) return m.newPath;
  return m.isFolder && path.startsWith(`${m.oldPath}/`) ? m.newPath + path.slice(m.oldPath.length) : null;
}

function applyMove(list: SharedByMeItem[], m: ItemMove): SharedByMeItem[] {
  return list.map((e) => {
    const path = movedTo(m, e.workspace_name, e.path);
    return path === null ? e : { ...e, workspace_name: m.toKey, path };
  });
}

/** Moves done here whose cloud copy isn't renamed yet: the server still
 *  answers with the old paths. */
let pendingMoves: ItemMove[] = [];
/** Ids of files shared through a folder, by place, so live editing goes on
 *  under a new name without asking the server first. */
const fileIds = new Map<string, string>();
const placeKey = (cloudKey: string, path: string) => `${cloudKey}\n${path}`;

export const knownFileId = (cloudKey: string, path: string) => fileIds.get(placeKey(cloudKey, path)) ?? null;
export function rememberFileId(cloudKey: string, path: string, id: string | null) {
  if (id) fileIds.set(placeKey(cloudKey, path), id);
  else fileIds.delete(placeKey(cloudKey, path));
}
/** True while the server doesn't know this new path yet. */
export const isMovePending = (cloudKey: string, path: string) =>
  pendingMoves.some(
    (m) => m.toKey === cloudKey && (path === m.newPath || (m.isFolder && path.startsWith(`${m.newPath}/`)))
  );

/** The share that covers one of your files: its own, or a folder's. */
export function findShare(list: SharedByMeItem[], cloudKey: string, path: string): SharedByMeItem | undefined {
  const here = list.filter((e) => e.workspace_name === cloudKey);
  return here.find((e) => !e.is_folder && e.path === path) ?? here.find((e) => e.is_folder && path.startsWith(`${e.path}/`));
}

interface CollabState {
  /** null until the first load; false when the database migration hasn't been run. */
  available: boolean | null;
  loading: boolean;
  sharedWithMe: SharedWithMeItem[];
  sharedByMe: SharedByMeItem[];
  notifications: CollabNotification[];
  accessTick: number;
  /** Goes up when the server has caught up with a rename or move. */
  moveTick: number;

  start: (userId: string) => void;
  stop: () => void;
  refresh: () => Promise<void>;
  /** One of your items was renamed or moved: the shares follow at once.
   *  Call the returned function when its cloud copy is renamed too. */
  itemMoved: (fromKey: string, oldPath: string, toKey: string, newPath: string, isFolder: boolean) => () => void;
  refreshNotifications: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  dismiss: (id: string) => Promise<void>;
}

let channel: RealtimeChannel | null = null;
let activeUser: string | null = null;
let refreshes = 0;
/** A folder rename touches one share row per moved file; coalesce the
 *  burst of realtime events into a single refresh. */
let shareChangeTimer: ReturnType<typeof setTimeout> | null = null;

export const useCollabStore = create<CollabState>((set, get) => ({
  available: null,
  loading: false,
  sharedWithMe: [],
  sharedByMe: [],
  notifications: [],
  accessTick: 0,
  moveTick: 0,

  start: (userId) => {
    if (!isSupabaseConfigured() || activeUser === userId) return;
    get().stop();
    activeUser = userId;
    void get().refresh();
    void get().refreshNotifications();

    // Your chosen colour follows you to other devices.
    void createClient()
      .from("profiles")
      .select("color")
      .eq("user_id", userId)
      .maybeSingle<{ color: string | null }>()
      .then(({ data }) => {
        if (data?.color && !useCollabPrefs.getState().myColor) useCollabPrefs.getState().setMyColor(data.color);
      });

    const supabase = createClient();
    channel = supabase
      .channel(`collab-account:${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "shares", filter: `recipient_id=eq.${userId}` }, () => {
        if (shareChangeTimer) clearTimeout(shareChangeTimer);
        shareChangeTimer = setTimeout(() => {
          shareChangeTimer = null;
          void get().refresh();
          set((s) => ({ accessTick: s.accessTick + 1 }));
        }, 300);
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, () => {
        void get().refreshNotifications();
        void get().refresh();
        set((s) => ({ accessTick: s.accessTick + 1 }));
      })
      .subscribe();
  },

  stop: () => {
    activeUser = null;
    if (channel) void createClient().removeChannel(channel);
    channel = null;
    fileIds.clear();
    set({ sharedWithMe: [], sharedByMe: [], notifications: [], available: null });
  },

  refresh: async () => {
    if (!activeUser) return;
    const mine = ++refreshes;
    set({ loading: true });
    try {
      const { with_me, by_me } = await collabApi.listShared();
      // An older answer must not replace a newer one.
      if (mine !== refreshes) return;
      set({ sharedWithMe: with_me ?? [], sharedByMe: pendingMoves.reduce(applyMove, by_me ?? []), available: true });
    } catch (err) {
      if (err instanceof CollabError && err.code === "not_set_up") set({ available: false });
    } finally {
      set({ loading: false });
    }
  },

  itemMoved: (fromKey, oldPath, toKey, newPath, isFolder) => {
    const move: ItemMove = { fromKey, oldPath, toKey, newPath, isFolder };
    pendingMoves = [...pendingMoves, move];
    const touched = get().sharedByMe.some((e) => movedTo(move, e.workspace_name, e.path) !== null);
    if (touched) set((s) => ({ sharedByMe: applyMove(s.sharedByMe, move) }));
    for (const [key, id] of [...fileIds]) {
      const [cloudKey, path] = key.split("\n");
      const next = movedTo(move, cloudKey, path);
      if (next === null) continue;
      fileIds.delete(key);
      fileIds.set(placeKey(toKey, next), id);
    }
    return () => {
      pendingMoves = pendingMoves.filter((m) => m !== move);
      set((s) => ({ moveTick: s.moveTick + 1 }));
      if (touched) void get().refresh();
    };
  },

  refreshNotifications: async () => {
    if (!activeUser) return;
    const supabase = createClient();
    const { data, error } = await supabase
      .from("notifications")
      .select("id, type, resource_id, resource_name, resource_type, file_type, permission, read, created_at, actor:profiles(display_name, avatar_url)")
      .order("created_at", { ascending: false })
      .limit(50);
    if (!error) set({ notifications: (data ?? []) as unknown as CollabNotification[] });
  },

  markRead: async (id) => {
    set((s) => ({ notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)) }));
    await createClient().from("notifications").update({ read: true }).eq("id", id);
  },

  markAllRead: async () => {
    const unread = get().notifications.filter((n) => !n.read).map((n) => n.id);
    if (unread.length === 0) return;
    set((s) => ({ notifications: s.notifications.map((n) => ({ ...n, read: true })) }));
    await createClient().from("notifications").update({ read: true }).in("id", unread);
  },

  dismiss: async (id) => {
    set((s) => ({ notifications: s.notifications.filter((n) => n.id !== id) }));
    await createClient().from("notifications").delete().eq("id", id);
  },
}));
