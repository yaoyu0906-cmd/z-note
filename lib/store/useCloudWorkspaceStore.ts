import { create } from "zustand";
import { createClient } from "@/lib/supabase/client";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useSyncStore } from "@/lib/store/useSyncStore";

/**
 * Cloud workspaces.
 *
 * Every row in synced_files carries a `workspace_name`, which is really a
 * *key* for the cloud group it belongs to. Cloud copies made before this
 * existed use the local folder's name as that key; new ones use
 * "ws:<workspaceId>", and the key is remembered in the folder's hidden
 * `.z-note-meta.json` (WorkspaceMeta.cloudKey). Two folders that happen to
 * have the same name therefore never share — or overwrite — cloud files.
 *
 * The name shown for a cloud group lives in the add-on `cloud_workspaces`
 * table (supabase/share_links.sql), so it can be renamed without touching
 * any synced_files row (and so ids, shares and links all survive).
 *
 * The first time a folder without a key is opened while signed in, and
 * the cloud already has a group with that folder's name, the person is
 * asked whether this folder is that group (e.g. the same folder on another
 * computer) or a separate one. Otherwise a fresh key is assigned silently.
 */

export const LEGACY_FALLBACK_NAME = "Workspace";

export function newCloudKey(workspaceId: string): string {
  return `ws:${workspaceId}`;
}

export interface CloudLinkPrompt {
  workspaceId: string;
  folderName: string;
  /** The existing cloud group key this folder may be. */
  cloudKey: string;
  /** How that group is shown in the Cloud list. */
  cloudLabel: string;
}

interface CloudWorkspaceState {
  /** cloud key -> display name, from cloud_workspaces. */
  names: Record<string, string>;
  /** Pending "is this the same folder?" questions; the first is shown. */
  prompts: CloudLinkPrompt[];

  loadNames: () => Promise<void>;
  /** Assigns a cloud key to every open workspace that doesn't have one,
   *  queueing a question where the answer isn't obvious, and keeps the
   *  display names of open workspaces' groups in step with their folder
   *  names. Safe to call repeatedly. */
  ensureKeys: () => Promise<void>;
  answerPrompt: (link: boolean) => Promise<void>;
  /** Renames a cloud group (display name only). */
  renameGroup: (cloudKey: string, displayName: string) => Promise<void>;
  /** The names the Cloud section shows right now, with "(2)" added to
   *  same-named groups, so other lists (Move to, Trash) match it. */
  shownLabels: Record<string, string>;
  setShownLabels: (labels: Record<string, string>) => void;
  /** Every folder per cloud group, in the order the Cloud tab lists them;
   *  null until the list has loaded. */
  groupFolders: Record<string, string[]> | null;
}

/** The label for a cloud group: its stored name, else the open local
 *  folder it belongs to, else the legacy key itself (a folder name). */
export function cloudGroupLabel(
  names: Record<string, string>,
  workspaces: { name: string; cloudKey: string | null }[],
  cloudKey: string
): string {
  const stored = names[cloudKey];
  if (stored) return stored;
  const local = workspaces.find((w) => w.cloudKey === cloudKey);
  if (local) return local.name;
  return cloudKey.startsWith("ws:") ? LEGACY_FALLBACK_NAME : cloudKey;
}

async function upsertName(userId: string, cloudKey: string, displayName: string): Promise<boolean> {
  const { error } = await createClient()
    .from("cloud_workspaces")
    .upsert(
      { user_id: userId, workspace_key: cloudKey, display_name: displayName.slice(0, 200), updated_at: new Date().toISOString() },
      { onConflict: "user_id,workspace_key" }
    );
  if (error) {
    // Most likely share_links.sql hasn't been (re-)run yet. Names then fall
    // back to the local folder name / legacy key; nothing else breaks.
    console.warn("Couldn't save cloud workspace name.", error.message);
    return false;
  }
  return true;
}

async function fetchCloudKeys(userId: string): Promise<Set<string>> {
  const { data, error } = await createClient().from("synced_files").select("workspace_name").eq("user_id", userId);
  if (error) throw error;
  return new Set(((data ?? []) as { workspace_name: string }[]).map((r) => r.workspace_name));
}

let namesLoading: Promise<void> | null = null;
// When the names were last loaded, and for whom: the Cloud list and the
// folder-restore pass both ask right after a page load, a moment apart.
// Local renames update `names` directly, so a recent copy is still right.
let namesLoadedAt = 0;
let namesLoadedFor: string | null = null;
const NAMES_FRESH_MS = 10_000;

async function loadNamesOnce(set: (partial: Partial<CloudWorkspaceState>) => void): Promise<void> {
  const userId = useAuthStore.getState().user?.id;
  if (!userId) return;
  const { data, error } = await createClient()
    .from("cloud_workspaces")
    .select("workspace_key, display_name")
    .eq("user_id", userId);
  if (error) {
    console.warn("Couldn't load cloud workspace names.", error.message);
    return;
  }
  const names: Record<string, string> = {};
  for (const row of (data ?? []) as { workspace_key: string; display_name: string }[]) {
    names[row.workspace_key] = row.display_name;
  }
  set({ names });
  namesLoadedAt = Date.now();
  namesLoadedFor = userId;
}

let ensuring: Promise<void> | null = null;
let ensureAgain = false;

export const useCloudWorkspaceStore = create<CloudWorkspaceState>((set, get) => ({
  names: {},
  shownLabels: {},
  groupFolders: null,
  setShownLabels: (labels) => {
    const prev = get().shownLabels;
    const same =
      Object.keys(prev).length === Object.keys(labels).length && Object.entries(labels).every(([k, v]) => prev[k] === v);
    if (!same) set({ shownLabels: labels });
  },
  prompts: [],

  loadNames: async () => {
    // Several parts of the app ask at once after sign-in; they share one request.
    if (namesLoading) return namesLoading;
    const userId = useAuthStore.getState().user?.id;
    if (userId && userId === namesLoadedFor && Date.now() - namesLoadedAt < NAMES_FRESH_MS) return;
    namesLoading = loadNamesOnce(set).finally(() => {
      namesLoading = null;
    });
    return namesLoading;
  },

  ensureKeys: async () => {
    // Serialize: workspaces can open while a previous pass is still running.
    if (ensuring) {
      ensureAgain = true;
      return ensuring;
    }
    ensuring = (async () => {
      do {
        ensureAgain = false;
        await ensureKeysOnce(get, set);
      } while (ensureAgain);
    })().finally(() => {
      ensuring = null;
    });
    return ensuring;
  },

  answerPrompt: async (link) => {
    const prompt = get().prompts[0];
    if (!prompt) return;
    set((s) => ({ prompts: s.prompts.slice(1) }));
    const workspace = useWorkspaceStore.getState().workspaces.find((w) => w.id === prompt.workspaceId);
    if (!workspace || workspace.cloudKey) return;
    const cloudKey = link ? prompt.cloudKey : newCloudKey(workspace.id);
    await assignKey(workspace.id, workspace.name, cloudKey, get, set);
  },

  renameGroup: async (cloudKey, displayName) => {
    const userId = useAuthStore.getState().user?.id;
    const trimmed = displayName.trim();
    if (!userId || !trimmed) return;
    const ok = await upsertName(userId, cloudKey, trimmed);
    if (ok) set((s) => ({ names: { ...s.names, [cloudKey]: trimmed.slice(0, 200) } }));
  },
}));

type GetState = () => CloudWorkspaceState;
type SetState = (partial: Partial<CloudWorkspaceState> | ((s: CloudWorkspaceState) => Partial<CloudWorkspaceState>)) => void;

async function assignKey(workspaceId: string, folderName: string, cloudKey: string, get: GetState, set: SetState) {
  await useWorkspaceStore.getState().setWorkspaceCloudKey(workspaceId, cloudKey);
  const userId = useAuthStore.getState().user?.id;
  // A linked legacy group keeps showing its own name unless it has none
  // stored and differs from the folder; a new group is named after the
  // folder so other devices see a real name, not "Workspace".
  if (userId && get().names[cloudKey] !== folderName && cloudKey !== folderName) {
    if (await upsertName(userId, cloudKey, folderName)) {
      set((s) => ({ names: { ...s.names, [cloudKey]: folderName } }));
    }
  }
  await useSyncStore.getState().refreshWorkspace(workspaceId);
}

async function ensureKeysOnce(get: GetState, set: SetState) {
  const userId = useAuthStore.getState().user?.id;
  if (!userId) return;
  const workspaces = useWorkspaceStore.getState().workspaces;
  const missing = workspaces.filter((w) => !w.cloudKey && !get().prompts.some((p) => p.workspaceId === w.id));

  await get().loadNames();

  // Open, linked folders: keep the cloud group's name matching the folder.
  for (const w of workspaces) {
    if (!w.cloudKey) continue;
    const stored = get().names[w.cloudKey];
    const implicit = !stored && w.cloudKey === w.name; // legacy key already reads right
    if (stored !== w.name && !implicit) {
      if (await upsertName(userId, w.cloudKey, w.name)) {
        set((s) => ({ names: { ...s.names, [w.cloudKey as string]: w.name } }));
      }
    }
  }

  if (missing.length === 0) return;

  let existing: Set<string>;
  try {
    existing = await fetchCloudKeys(userId);
  } catch (err) {
    console.error("Couldn't check existing cloud workspaces.", err);
    return; // Try again next time; sync stays off for these until then.
  }
  const names = get().names;
  for (const key of Object.keys(names)) existing.add(key);

  const claimed = new Set<string>();
  for (const w of useWorkspaceStore.getState().workspaces) if (w.cloudKey) claimed.add(w.cloudKey);
  for (const p of get().prompts) claimed.add(p.cloudKey);

  const newPrompts: CloudLinkPrompt[] = [];
  for (const w of missing) {
    // This very folder synced before (its key was lost, e.g. the metadata
    // file was rewritten by an older Z-Note) — no need to ask.
    if (existing.has(newCloudKey(w.id))) {
      claimed.add(newCloudKey(w.id));
      await assignKey(w.id, w.name, newCloudKey(w.id), get, set);
      continue;
    }
    const candidates = [...existing].filter(
      (key) => !claimed.has(key) && (names[key] ? names[key] === w.name : key === w.name)
    );
    // Prefer the legacy group named exactly like the folder.
    const match = candidates.find((key) => key === w.name) ?? candidates[0];
    if (match) {
      claimed.add(match);
      newPrompts.push({
        workspaceId: w.id,
        folderName: w.name,
        cloudKey: match,
        cloudLabel: cloudGroupLabel(names, [], match),
      });
    } else {
      await assignKey(w.id, w.name, newCloudKey(w.id), get, set);
    }
  }
  if (newPrompts.length > 0) set((s) => ({ prompts: [...s.prompts, ...newPrompts] }));
}
