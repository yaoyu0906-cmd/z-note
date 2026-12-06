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
interface CollabState {
  /** null until the first load; false when the database migration hasn't been run. */
  available: boolean | null;
  loading: boolean;
  sharedWithMe: SharedWithMeItem[];
  sharedByMe: SharedByMeItem[];
  notifications: CollabNotification[];
  accessTick: number;

  start: (userId: string) => void;
  stop: () => void;
  refresh: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  dismiss: (id: string) => Promise<void>;
}

let channel: RealtimeChannel | null = null;
let activeUser: string | null = null;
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
    set({ sharedWithMe: [], sharedByMe: [], notifications: [], available: null });
  },

  refresh: async () => {
    if (!activeUser) return;
    set({ loading: true });
    try {
      const { with_me, by_me } = await collabApi.listShared();
      set({ sharedWithMe: with_me ?? [], sharedByMe: by_me ?? [], available: true });
    } catch (err) {
      if (err instanceof CollabError && err.code === "not_set_up") set({ available: false });
    } finally {
      set({ loading: false });
    }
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
