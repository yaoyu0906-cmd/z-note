"use client";

import type { DragEvent, MouseEvent, ReactNode } from "react";
import { Ellipsis } from "lucide-react";
import { FILE_ICON } from "@/components/workspace/fileTypes";
import { RowAction, TreeRow } from "@/components/workspace/TreeRow";
import { useActiveNoteId, useOpenNote } from "@/lib/useOpenNote";
import type { Note } from "@/lib/types/note";

/** A note in any of the sidebar's lists. Its menu opens from the ... button
 *  or a right-click. */
export function FileRow({
  note,
  depth,
  held,
  badge,
  onMenu,
  onDragStart,
}: {
  note: Note;
  depth: number;
  held: boolean;
  badge?: ReactNode;
  onMenu: { at: (e: MouseEvent, note: Note) => void; from: (e: MouseEvent, note: Note) => void };
  onDragStart?: (e: DragEvent) => void;
}) {
  const open = useOpenNote();
  const activeId = useActiveNoteId();
  return (
    <TreeRow
      depth={depth}
      label={note.title}
      icon={FILE_ICON[note.type]}
      onPress={() => open(note)}
      active={activeId === note.id}
      held={held}
      badge={badge}
      draggable={!!onDragStart}
      onDragStart={onDragStart}
      onContextMenu={(e) => onMenu.at(e, note)}
      actions={<RowAction label="More" icon={Ellipsis} onClick={(e) => onMenu.from(e, note)} />}
    />
  );
}
