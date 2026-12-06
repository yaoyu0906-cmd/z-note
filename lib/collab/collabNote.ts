import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useDraftStore } from "@/lib/store/useDraftStore";
import { collabApi, type Permission } from "@/lib/collab/api";
import { parseCollabNoteId, titleFromPath } from "@/lib/collab/ids";
import type { Note } from "@/lib/types/note";

/** Permission each opened shared note was loaded with — the editor uses it
 *  to start read-only for viewers before its live session has connected. */
const loadedPermission = new Map<string, Permission>();

export function collabNotePermission(noteId: string): Permission | undefined {
  return loadedPermission.get(noteId);
}

/**
 * Loads a note someone shared with you and builds the same Note object
 * every editor already renders — exactly how cloud-only notes work
 * (lib/cloudNote.ts), just fetched by file id through collab_get_file so
 * the database checks access.
 */
export async function loadCollabNote(id: string): Promise<{ note: Note } | { error: string }> {
  const fileId = parseCollabNoteId(id);
  if (!fileId) return { error: "This link isn't a shared note." };
  try {
    const file = await collabApi.getFile(fileId);
    loadedPermission.set(id, file.permission);
    // An editor re-opened in this session keeps its in-progress draft.
    if (!useDraftStore.getState().hasDraft(id)) useWorkspaceStore.getState().setNoteContent(id, file.content);
    return {
      note: {
        id,
        title: titleFromPath(file.path),
        type: file.file_type,
        path: file.path,
        tagIds: [],
        isFavorite: false,
        createdAt: file.updated_at,
        updatedAt: file.updated_at,
        hasLocalHandle: false,
      },
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "This item isn't available." };
  }
}
