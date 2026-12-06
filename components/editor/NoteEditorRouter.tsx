"use client";

import type { Note } from "@/lib/types/note";
import { MarkdownEditor } from "@/components/editor/MarkdownEditor";
import { RichNoteEditor } from "@/components/editor/RichNoteEditor";
import { CanvasEditor } from "@/components/editor/CanvasEditor";
import { useSettingsStore } from "@/lib/store/useSettingsStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useApiKeyStore } from "@/lib/store/useApiKeyStore";

interface NoteEditorRouterProps {
  note: Note;
}

export function NoteEditorRouter({ note }: NoteEditorRouterProps) {
  const activeProvider = useSettingsStore((s) => s.activeProvider);
  const selectedModels = useSettingsStore((s) => s.selectedModels);
  const thinkingLevels = useSettingsStore((s) => s.thinkingLevels);
  const handle = useWorkspaceStore((s) => s.getFileHandle(note.id));
  const initialContent = useWorkspaceStore((s) => s.noteContents[note.id]);
  // The vault only ever holds decrypted keys in memory for this session
  // (see lib/store/useApiKeyStore.ts) — every AI surface reads from here
  // rather than each managing its own unlock flow.
  const apiKey = useApiKeyStore((s) => s.keys[activeProvider]) ?? null;

  const aiProps = {
    provider: activeProvider,
    apiKey,
    model: selectedModels[activeProvider],
    thinkingLevel: thinkingLevels[activeProvider],
  };

  switch (note.type) {
    case "canvas":
      return <CanvasEditor note={note} handle={handle} initialContent={initialContent} {...aiProps} />;
    case "note":
      return <RichNoteEditor note={note} handle={handle} initialContent={initialContent} {...aiProps} />;
    case "md":
    case "txt":
    default:
      return <MarkdownEditor note={note} handle={handle} initialContent={initialContent} {...aiProps} />;
  }
}
