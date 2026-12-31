"use client";

import { useMemo, useState } from "react";
import { useMarkdownHtml } from "@/lib/safeHtml";
import { useEditor, EditorContent } from "@tiptap/react";
import { sharedExtensions, PROSE_CLASSES } from "@/components/editor/RichNoteEditor";
import { MARKDOWN_PROSE_CLASSES } from "@/components/editor/MarkdownEditor";
import { noteParseOptions } from "@/lib/editor/noteHtml";
import { taskListHtml } from "@/lib/editor/taskList";
import { CanvasSurface } from "@/components/editor/canvas/CanvasSurface";
import { useCanvasEditorState, parseCanvasDocument } from "@/lib/canvas/useCanvasEditorState";
import { useSettingsStore } from "@/lib/store/useSettingsStore";
import type { NoteFileType } from "@/lib/fs/fileSystemAccess";

/**
 * Renders a note for someone who can only look at it (the view-only link
 * page). Reuses the editors' own rendering — the rich editor's extensions,
 * the markdown preview styling, the canvas surface in read-only mode — so a
 * shared note looks the same as it does in Z-Note. Content comes from
 * someone else, so nothing here can run script: markdown HTML is sanitized
 * and rich notes go through Tiptap's schema.
 */
export function ReadOnlyContent({ fileType, content }: { fileType: NoteFileType; content: string }) {
  switch (fileType) {
    case "note":
      return <RichView content={content} />;
    case "canvas":
      return <CanvasView content={content} />;
    case "txt":
      return (
        <pre className="p-4 h-full overflow-auto zn-scroll whitespace-pre-wrap break-words font-mono text-sm text-ink dark:text-inkDark">
          {content}
        </pre>
      );
    case "md":
    default:
      return <MarkdownView content={content} />;
  }
}

function MarkdownView({ content }: { content: string }) {
  const html = useMarkdownHtml(content);
  const shown = useMemo(() => taskListHtml(html, false, content), [html, content]);
  return <div className={MARKDOWN_PROSE_CLASSES} dangerouslySetInnerHTML={{ __html: shown }} />;
}

function RichView({ content }: { content: string }) {
  const [parseOptions] = useState(() => noteParseOptions(content));
  const editor = useEditor({
    extensions: sharedExtensions(),
    content,
    parseOptions,
    editable: false,
    editorProps: { attributes: { class: PROSE_CLASSES } },
    immediatelyRender: false,
  });
  return (
    <div className="h-full overflow-auto zn-scroll">
      <EditorContent editor={editor} />
    </div>
  );
}

function CanvasView({ content }: { content: string }) {
  const settings = useSettingsStore((s) => s.canvasSettings);
  const initial = useMemo(() => parseCanvasDocument(content), [content]);
  const state = useCanvasEditorState(initial);
  return (
    <div className="relative h-full bg-paper dark:bg-paperDark">
      <CanvasSurface
        state={state}
        settings={settings}
        readOnly
        onContextMenu={() => undefined}
        onOpenFileLink={() => undefined}
        onViewImageFullscreen={() => undefined}
      />
    </div>
  );
}
