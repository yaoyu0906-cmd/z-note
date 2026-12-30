import { FileText, FileType2, NotebookPen, Shapes, type LucideIcon } from "lucide-react";
import type { NoteType } from "@/lib/types/note";

/** One icon per kind of file, the same everywhere in the app. */
export const FILE_ICON: Record<NoteType, LucideIcon> = {
  md: FileText,
  txt: FileType2,
  note: NotebookPen,
  canvas: Shapes,
};

export const FILE_TYPES: { type: NoteType; label: string; hint: string }[] = [
  { type: "md", label: "Markdown", hint: ".md" },
  { type: "txt", label: "Plain text", hint: ".txt" },
  { type: "note", label: "Rich note", hint: ".note" },
  { type: "canvas", label: "Canvas", hint: ".canvas" },
];
