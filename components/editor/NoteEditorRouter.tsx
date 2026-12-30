"use client";

import type { Note } from "@/lib/types/note";
import { BrowserNoteBar } from "@/components/editor/BrowserNoteBar";
import { isBrowserNote } from "@/lib/fs/browserNotes";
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
  if (!isBrowserNote(note)) return <Editor note={note} />;
  return (
    <div className="flex h-full flex-col">
      <BrowserNoteBar key={note.id} note={note} />
      <div className="min-h-0 flex-1">
        <Editor note={note} />
      </div>
    </div>
  );
}

function Editor({ note }: NoteEditorRouterProps) {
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

  // key: one editor per note. Each editor reads its note's content once
  // when it's created, so going from one note straight to another of the
  // same type must make a new editor, or typing would land in the note
  // that was open before (and be saved into its file).
  switch (note.type) {
    case "canvas":
      return <CanvasEditor key={note.id} note={note} handle={handle} initialContent={initialContent} {...aiProps} />;
    case "note":
      return <RichNoteEditor key={note.id} note={note} handle={handle} initialContent={initialContent} {...aiProps} />;
    case "md":
    case "txt":
    default:
      return <MarkdownEditor key={note.id} note={note} handle={handle} initialContent={initialContent} {...aiProps} />;
  }
}
