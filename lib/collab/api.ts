import { createClient } from "@/lib/supabase/client";
import type { NoteFileType } from "@/lib/fs/fileSystemAccess";

export type Permission = "viewer" | "editor" | "owner";

export interface PersonSummary {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  color: string | null;
}

export interface Collaborator extends PersonSummary {
  permission: Permission;
  inherited: boolean;
  via?: string;
}

export interface SharedWithMeItem {
  resource_id: string;
  is_folder: boolean;
  path: string;
  workspace_name: string;
  file_type: NoteFileType | null;
  updated_at: string;
  permission: Exclude<Permission, "owner">;
  owner: PersonSummary;
}

export interface SharedByMeItem {
  resource_id: string;
  is_folder: boolean;
  path: string;
  workspace_name: string;
  file_type: NoteFileType | null;
  updated_at: string;
  collaborator_count: number;
}

export interface CollabFile {
  id: string;
  owner_id: string;
  workspace_name: string;
  path: string;
  file_type: NoteFileType;
  content: string;
  version: number;
  updated_at: string;
  permission: Permission;
}

export interface FolderEntry {
  id: string;
  path: string;
  is_folder: boolean;
  file_type: NoteFileType | null;
  updated_at: string;
}

export type WriteResult = { ok: true; version: number } | { ok: false; version: number; content: string };

/** Turns a database error into one short sentence a person can act on. */
export class CollabError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "CollabError";
    this.code = code;
  }
}

const FRIENDLY: Record<string, string> = {
  user_not_found: "No Z-Note account uses that email. They need to sign up first.",
  cannot_share_with_self: "That's your own account.",
  forbidden: "Only the owner can do that.",
  not_found: "This item no longer exists, or you no longer have access to it.",
  recipient_quota_exceeded: "They don't have enough cloud storage to take ownership of this.",
  invalid_permission: "That permission isn't valid.",
  is_folder: "That's a folder, not a file.",
  not_a_folder: "That's a file, not a folder.",
};

function toCollabError(error: { message?: string; code?: string } | null): CollabError {
  const message = error?.message ?? "";
  if (error?.code === "PGRST202" || /could not find the function/i.test(message)) {
    return new CollabError(
      "not_set_up",
      "Collaboration isn't set up on this Supabase project yet — run supabase/collaboration.sql."
    );
  }
  if (/quota_exceeded/.test(message)) {
    return new CollabError("quota_exceeded", "The owner's cloud storage is full, so this change can't be saved.");
  }
  for (const code of Object.keys(FRIENDLY)) {
    if (message.includes(code)) return new CollabError(code, FRIENDLY[code]);
  }
  if (/fetch|network/i.test(message)) return new CollabError("network", "Couldn't reach the server. Check your connection.");
  return new CollabError("unknown", "Something went wrong. Please try again.");
}

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc(fn, args ?? {});
  if (error) throw toCollabError(error);
  return data as T;
}

export const collabApi = {
  listShared: () => rpc<{ with_me: SharedWithMeItem[]; by_me: SharedByMeItem[] }>("collab_list_shared"),
  listCollaborators: (resourceId: string) => rpc<Collaborator[]>("collab_list_collaborators", { p_resource_id: resourceId }),
  listFolder: (folderId: string) => rpc<FolderEntry[]>("collab_list_folder", { p_folder_id: folderId }),
  getFile: (fileId: string) => rpc<CollabFile>("collab_get_file", { p_file_id: fileId }),
  state: (fileId: string) =>
    rpc<{ permission: Permission | null; version?: number; path?: string }>("collab_state", { p_file_id: fileId }),
  write: (fileId: string, baseVersion: number, content: string) =>
    rpc<WriteResult>("collab_write", { p_file_id: fileId, p_base_version: baseVersion, p_content: content }),
  lookup: (workspaceName: string, path: string) =>
    rpc<{ id: string; is_folder: boolean; version: number } | null>("collab_lookup_file", { p_workspace: workspaceName, p_path: path }),
  share: (resourceId: string, email: string, permission: Permission) =>
    rpc<{ recipient_id: string }>("collab_share", { p_resource_id: resourceId, p_email: email, p_permission: permission }),
  setPermission: (resourceId: string, recipientId: string, permission: Permission) =>
    rpc<unknown>("collab_set_permission", { p_resource_id: resourceId, p_recipient: recipientId, p_permission: permission }),
  unshare: (resourceId: string, recipientId: string) =>
    rpc<void>("collab_unshare", { p_resource_id: resourceId, p_recipient: recipientId }),
  stopSharing: (resourceId: string) => rpc<void>("collab_stop_sharing", { p_resource_id: resourceId }),
  setColor: (color: string | null) => rpc<void>("collab_set_color", { p_color: color }),
  getLink: (resourceId: string) => rpc<string | null>("collab_get_link", { p_resource_id: resourceId }),
  createLink: (resourceId: string) => rpc<string>("collab_create_link", { p_resource_id: resourceId }),
  revokeLink: (resourceId: string) => rpc<void>("collab_revoke_link", { p_resource_id: resourceId }),
};

/** Where a view-only link opens. */
export function viewLinkUrl(token: string): string {
  return `${window.location.origin}/view/${token}`;
}

export function friendlyCollabError(err: unknown): string {
  if (err instanceof CollabError) return err.message;
  return "Something went wrong. Please try again.";
}
