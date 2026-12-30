/** What's being dragged in the Local list: a file (a note id) or a whole
 *  folder, between folders and between open workspaces. */
export type DragItem =
  | { kind: "file"; noteId: string }
  | { kind: "folder"; workspaceId: string; path: string };

export const DRAG_MIME = "application/x-znote-item";

export function readDragItem(e: React.DragEvent): DragItem | null {
  try {
    const raw = e.dataTransfer.getData(DRAG_MIME);
    return raw ? (JSON.parse(raw) as DragItem) : null;
  } catch {
    return null;
  }
}
