import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import type { NoteFileType } from "@/lib/fs/fileSystemAccess";

/** Reader side of a view-only link (see share_links / public_link_* in
 *  supabase/collaboration.sql). Works without an account. */

export interface PublicFile {
  is_folder: false;
  name: string;
  path?: string;
  owner_name?: string | null;
  file_type: NoteFileType;
  content: string;
  updated_at: string;
}

export interface PublicFolderEntry {
  id: string;
  /** Relative to the linked folder. */
  path: string;
  is_folder: boolean;
  file_type: NoteFileType | null;
  updated_at: string;
}

export interface PublicFolder {
  is_folder: true;
  name: string;
  owner_name: string | null;
  updated_at: string;
  entries: PublicFolderEntry[];
}

export type PublicLinkResult = PublicFile | PublicFolder;

export class PublicLinkError extends Error {}

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T | null> {
  if (!isSupabaseConfigured()) throw new PublicLinkError("This Z-Note setup has no cloud project, so links can't be opened.");
  const { data, error } = await createClient().rpc(fn, args);
  if (error) {
    if (/fetch|network/i.test(error.message)) throw new PublicLinkError("Couldn't reach the server. Check your connection.");
    if (error.code === "PGRST202" || /could not find the function/i.test(error.message)) {
      throw new PublicLinkError("View-only links aren't set up on this Z-Note server yet.");
    }
    throw new PublicLinkError("Something went wrong on the server. Please try again in a moment.");
  }
  return (data ?? null) as T | null;
}

export const publicLinkApi = {
  open: (token: string) => call<PublicLinkResult>("public_link_open", { p_token: token }),
  file: (token: string, fileId: string) => call<PublicFile>("public_link_file", { p_token: token, p_file_id: fileId }),
};
