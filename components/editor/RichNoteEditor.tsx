"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useEditor, EditorContent, getMarkRange, createDocument } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import ImageExtension from "@tiptap/extension-image";
import Link from "@tiptap/extension-link";
import TextStyle from "@tiptap/extension-text-style";
import { Color } from "@tiptap/extension-color";
import Underline from "@tiptap/extension-underline";
import Highlight from "@tiptap/extension-highlight";
import { Pencil, Eye, SquareSplitHorizontal } from "lucide-react";
import { RichNoteToolbar } from "@/components/editor/RichNoteToolbar";
import { isAppShortcut } from "@/lib/keyboard/useKeyboardShortcuts";
import { LinkDialog } from "@/components/editor/LinkDialog";
import { ColorPicker } from "@/components/editor/ColorPicker";
import { EditableFilename } from "@/components/editor/EditableFilename";
import { IconButton } from "@/components/ui";
import { FontSize, TabIndent } from "@/lib/editor/extensions/customExtensions";
import { Quote, QuoteSpeaker } from "@/lib/editor/extensions/quote";
import { ThemedCodeBlock } from "@/lib/editor/extensions/codeBlock";
import { PageBlockNode } from "@/lib/editor/extensions/pageBlockNode";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useRenameNote } from "@/lib/useRenameNote";
import { useActiveEditorStore } from "@/lib/store/useActiveEditorStore";
import { useAIEditorBridge, type AIApplyMode } from "@/lib/store/useAIEditorBridge";
import { useSettingsStore } from "@/lib/store/useSettingsStore";
import { useUIStore } from "@/lib/store/useUIStore";
import { useApiKeyStore } from "@/lib/store/useApiKeyStore";
import { useSyncStore } from "@/lib/store/useSyncStore";
import { isCloudNoteId, pushCloudOnlyNote } from "@/lib/cloudNote";
import { useCloudRealtime } from "@/lib/useCloudRealtime";
import { useSyncedPullOnOpen } from "@/lib/useSyncedPullOnOpen";
import { useDraftStore } from "@/lib/store/useDraftStore";
import { useDraftFromOtherPane } from "@/lib/useDraftFromOtherPane";
import { readFile, writeFile } from "@/lib/fs/fileSystemAccess";
import { AI_MAINTENANCE_MODE } from "@/lib/ai/maintenance";
import { SelectionToolbar } from "@/components/ai/SelectionToolbar";
import { DOMParser as PMDOMParser } from "@tiptap/pm/model";
import { noteParseOptions } from "@/lib/editor/noteHtml";
import { RemoteCursors, remoteCursorsKey, type RemoteCursorMark } from "@/lib/editor/extensions/remoteCursors";
import { isBrowserNote } from "@/lib/fs/browserNotes";
import { ShareButton } from "@/components/collab/ShareButton";
import { PresenceBar, usePeerColor } from "@/components/collab/PresenceBar";
import { CollabBanner } from "@/components/collab/CollabBanner";
import { useCollabSession, useSessionCursors, useSessionSnapshot, collabReadOnly } from "@/lib/collab/useCollab";
import { createTextStrategy } from "@/lib/collab/strategies";
import { isCollabNoteId } from "@/lib/collab/ids";
import { collabNotePermission } from "@/lib/collab/collabNote";
import type { CollabSession } from "@/lib/collab/session";
import type { Provider } from "@/lib/ai/providers";
import type { ThinkingLevel } from "@/lib/types/ai";
import type { Note } from "@/lib/types/note";
import { NoteLinks, refreshNoteLinks } from "@/lib/editor/extensions/noteLinks";
import { linkKey, linkNamesIn, typingLinkQuery } from "@/lib/noteLinks";
import { BacklinksFooter, LinkMessage, useLinkSuggest, useMissingLinks, useOpenNoteLink } from "@/components/editor/NoteLinks";
import { ExportPdfButton } from "@/components/editor/ExportPdfButton";
import { printToPdf, snapshotHtml, visibleBackground } from "@/lib/exportPdf";
import { OutlineButton, OutlinePanel, useOutlineOpen, type OutlineHeading } from "@/components/editor/OutlinePanel";

// A new rich note starts truly empty; the hint is a placeholder (see
// sharedExtensions), not text. Real starter text used to end up in the
// middle of what people typed, and made a fresh note look unsaved.
const STARTER_CONTENT = "";

// Shared so the editable pane and the read-only preview pane render
// identically — headings, links, and colors should look the same in
// both places, just with editing capability toggled.
export const PROSE_CLASSES =
  "prose prose-sm dark:prose-invert max-w-none focus:outline-none min-h-[50vh] " +
  "prose-h1:text-2xl prose-h1:font-bold " +
  "prose-h2:text-xl prose-h2:font-semibold prose-h2:mt-6 " +
  "prose-h3:text-base prose-h3:font-semibold prose-h3:mt-4 " +
  "prose-a:text-blue-600 dark:prose-a:text-blue-400 prose-a:underline prose-a:font-normal prose-a:cursor-pointer " +
  "prose-code:text-accent dark:prose-code:text-accentDark prose-code:before:content-none prose-code:after:content-none " +
  "prose-blockquote:border-l-0 prose-blockquote:pl-0 " +
  "prose-hr:border-line dark:prose-hr:border-lineDark " +
  "prose-mark:bg-yellow-200 dark:prose-mark:bg-yellow-500/40 prose-mark:text-inherit";

export function sharedExtensions() {
  return [
    StarterKit.configure({ blockquote: false, codeBlock: false }),
    Placeholder.configure({
      placeholder: ({ node }: { node: { type: { name: string } } }) =>
        node.type.name === "speaker" ? "Attribution (optional)…" : "Start writing, or insert a block from the toolbar above.",
    }),
    ImageExtension.configure({ HTMLAttributes: { class: "rounded-md" } }),
    TextStyle,
    Color,
    FontSize,
    Underline,
    Highlight.configure({ multicolor: false }),
    TabIndent,
    Quote,
    QuoteSpeaker,
    ThemedCodeBlock,
    PageBlockNode,
    Link.configure({
      openOnClick: false,
      HTMLAttributes: { target: "_blank", rel: "noopener noreferrer" },
    }),
  ];
}

type Mode = "edit" | "view" | "split";

interface RichNoteEditorProps {
  note: Note;
  handle?: FileSystemFileHandle;
  initialContent?: string;
  provider: Provider;
  apiKey: string | null;
  model: string;
  thinkingLevel?: ThinkingLevel;
}

export function RichNoteEditor({ note, handle, initialContent, provider, apiKey, model, thinkingLevel }: RichNoteEditorProps) {
  const [mode, setMode] = useState<Mode>("edit");
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const [cloudSaveError, setCloudSaveError] = useState<string | null>(null);
  const [selectionRect, setSelectionRect] = useState<DOMRect | null>(null);
  const [selectedText, setSelectedText] = useState("");
  const renameNote = useRenameNote();
  const setNoteContent = useWorkspaceStore((s) => s.setNoteContent);
  const registerSave = useActiveEditorStore((s) => s.registerSave);
  const registerAITarget = useAIEditorBridge((s) => s.registerAITarget);

  // Quick Actions (the floating selection toolbar here) use their own
  // provider/model from Settings → AI, independent of the `provider`/
  // `model`/`apiKey` props above — see useSettingsStore.ts's
  // quickActionsProvider/quickActionsModels.
  const quickActionsProvider = useSettingsStore((s) => s.quickActionsProvider);
  const quickActionsModels = useSettingsStore((s) => s.quickActionsModels);
  const quickActionsThinkingLevel = useSettingsStore((s) => s.thinkingLevels[s.quickActionsProvider]);
  const quickActionsApiKey = useApiKeyStore((s) => s.keys[quickActionsProvider]) ?? null;

  const modeRef = useRef<Mode>("edit");
  modeRef.current = mode;
  const viewEditorRef = useRef<ReturnType<typeof useEditor>>(null);
  const sessionRef = useRef<CollabSession | null>(null);
  // The file's live session in whichever split pane holds it (this one's
  // own, or the other pane's): saving, read-only and pausing other remote
  // updates go through it (lib/collab/useCollab.ts).
  const liveRef = useRef<CollabSession | null>(null);
  /** What this pane last wrote to the shared draft (so it can tell its
   *  own writes from the other split pane's). */
  const ownDraftRef = useRef<string | null>(null);
  // True once this editor holds its real starting content (a cached draft,
  // the file read from disk, or the loaded cloud/shared copy).
  const [contentReady, setContentReady] = useState(() => useDraftStore.getState().hasDraft(note.id) || !handle);

  // ---- Links between notes ([[Name]]) and the outline ---------------------
  const { openLink, linkMessage, clearLinkMessage } = useOpenNoteLink(note);
  const openLinkRef = useRef(openLink);
  openLinkRef.current = openLink;
  // Links to notes that can't be found are drawn as broken. The names
  // come from the text (read on every change, below).
  const [linkNamesKey, setLinkNamesKey] = useState("[]");
  const linkNames = useMemo(() => JSON.parse(linkNamesKey) as string[], [linkNamesKey]);
  const missingLinks = useMissingLinks(note, linkNames);
  const missingLinksRef = useRef(missingLinks);
  missingLinksRef.current = missingLinks;
  const { updateLinkSuggest, closeLinkSuggest, handleLinkKey, linkPopup } = useLinkSuggest(note, (target) => {
    const ed = editorRef.current;
    if (!ed) return;
    const { $from, from } = ed.state.selection;
    const query = typingLinkQuery($from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc"));
    if (query === null) return;
    const start = from - query.length - 2;
    const closing = ed.state.doc.textBetween(from, Math.min(from + 2, $from.end()), undefined, "\ufffc") === "]]";
    ed.chain()
      .focus()
      .insertContentAt({ from: start, to: closing ? from + 2 : from }, { type: "text", text: `[[${target.title}]]` })
      .run();
  });
  const handleLinkKeyRef = useRef(handleLinkKey);
  handleLinkKeyRef.current = handleLinkKey;
  const [outlineOpen, setOutlineOpen] = useOutlineOpen();
  const [headings, setHeadings] = useState<OutlineHeading[]>([]);

  const [firstContent] = useState(() => {
    const html = useDraftStore.getState().getDraft(note.id) ?? (initialContent || STARTER_CONTENT);
    return { html, options: noteParseOptions(html) };
  });
  const editor = useEditor({
    // RemoteCursors only on the editable pane — the split preview shows
    // the document, not who is where in it.
    extensions: [...sharedExtensions(), RemoteCursors, NoteLinks.configure({ onOpen: () => (name) => void openLinkRef.current(name), isMissing: () => (name) => missingLinksRef.current.has(linkKey(name)) })],
    // Resume an in-progress draft if this note was already open earlier
    // in this session, rather than always starting from the last-saved
    // content — this is what keeps unsaved edits alive across tab
    // switches. Only read once: Tiptap only honors `content` at creation.
    content: firstContent.html,
    parseOptions: firstContent.options,
    editorProps: {
      attributes: { class: PROSE_CLASSES },
      // The "[[" note list owns arrow keys / Enter / Escape while it's open.
      handleKeyDown: (_view, event) => handleLinkKeyRef.current(event),
      // The app's shortcuts come before the editor's hidden ones
      // (Ctrl+Shift+S opens the Scratch pad, it doesn't cross text out).
      handleDOMEvents: { keydown: (_view, event) => isAppShortcut(event) },
    },
    immediatelyRender: false,
    onUpdate: ({ editor: updated, transaction }) => {
      // Only real document edits count as a draft (e.g. not a change of
      // the editable flag, which Tiptap also reports as an update).
      if (!transaction.docChanged) return;
      // Keep the read-only split preview in sync without re-triggering
      // its own (nonexistent) update handler. Only worth doing while the
      // split preview is actually showing — re-parsing the whole
      // document into a hidden editor on every keystroke is what made
      // typing quickly in a long note laggy. (Switching into split mode
      // re-syncs it; see the effect below.)
      if (modeRef.current === "split") viewEditorRef.current?.commands.setContent(updated.getJSON(), false);
      const html = updated.getHTML();
      ownDraftRef.current = html;
      useDraftStore.getState().setDraft(note.id, html);
      sessionRef.current?.noteLocalChange();
    },
  });
  const editorRef = useRef(editor);
  editorRef.current = editor;

  // The same note open in the other split pane: take its edits in. Only
  // the part that differs is replaced, so this pane's cursor and its own
  // undo history (for everything else) survive. Not an undo step here
  // (undo belongs to the pane that made the change), and not written
  // back to the draft, so the panes don't echo. A shared note's live
  // session runs in only one of the two panes (lib/collab/liveClaims.ts);
  // when it's this one, the other pane's edits are sent on from here.
  useDraftFromOtherPane(note.id, (draft) => {
    const ed = editorRef.current;
    if (!ed || ed.isDestroyed) return;
    if (draft === ownDraftRef.current || draft === ed.getHTML()) return;
    let next;
    try {
      next = createDocument(draft, ed.schema, noteParseOptions(draft));
    } catch {
      return;
    }
    const current = ed.state.doc;
    const start = current.content.findDiffStart(next.content);
    if (start === null) return;
    const end = current.content.findDiffEnd(next.content);
    if (!end) return;
    let { a: endA, b: endB } = end;
    // When the change repeats text next to it, the two ends can cross.
    const overlap = start - Math.min(endA, endB);
    if (overlap > 0) {
      endA += overlap;
      endB += overlap;
    }
    const tr = ed.state.tr.replace(start, endA, next.slice(start, endB));
    tr.setMeta("addToHistory", false);
    tr.setMeta("preventUpdate", true);
    ed.view.dispatch(tr);
    ownDraftRef.current = ed.getHTML();
    if (modeRef.current === "split") viewEditorRef.current?.commands.setContent(ed.getJSON(), false);
    sessionRef.current?.noteLocalChange();
  });

  // Read-only mirror used only when mode === "split". Always instantiated
  // (hooks can't be conditional) but only mounted in the DOM when needed.
  const viewEditor = useEditor({
    extensions: [...sharedExtensions(), NoteLinks.configure({ onOpen: () => (name) => void openLinkRef.current(name), isMissing: () => (name) => missingLinksRef.current.has(linkKey(name)) })],
    content: firstContent.html,
    parseOptions: firstContent.options,
    editable: false,
    editorProps: { attributes: { class: PROSE_CLASSES } },
    immediatelyRender: false,
  });
  viewEditorRef.current = viewEditor;
  useEffect(() => {
    // Entering split mode: bring the preview up to date with whatever is
    // currently in the editor (it isn't kept in sync while hidden).
    if (mode === "split" && editor && viewEditor) viewEditor.commands.setContent(editor.getJSON(), false);
  }, [mode, editor, viewEditor]);


  // The last content known to be safely stored — lets a save skip
  // rewriting identical content.
  const lastSavedRef = useRef<string | null>(null);

  // Establish (or confirm) the known-good baseline for this note. If a
  // draft was already cached, the baseline is already set from whenever
  // that draft was first loaded — re-reading disk here would either be
  // redundant or, worse, clobber in-progress edits, so this only runs for
  // a note with no cached draft yet, i.e. genuinely being opened fresh
  // this session.
  useEffect(() => {
    if (!editor) return;
    if (useDraftStore.getState().hasDraft(note.id)) {
      lastSavedRef.current = useDraftStore.getState().savedContent[note.id] ?? null;
      setContentReady(true);
      return;
    }
    if (handle) {
      // This effect can run more than once for one opening (the editor
      // can be recreated, and React re-runs effects in development). A
      // superseded read must not touch anything: it used to record a
      // draft that the next read then mistook for the person's typing,
      // so the template stayed on screen while the file became the
      // "saved" version — and autosave wrote the template over the file.
      let cancelled = false;
      const before = editor.getHTML();
      setContentReady(false);
      readFile(handle).then((html) => {
        if (cancelled || editor.isDestroyed) return;
        // The editor is read-only until this read finishes, so it can only
        // differ from `before` if text really was typed (e.g. a cached
        // draft restored) — then that text stays and the disk content just
        // becomes the baseline it's measured against.
        if (editor.getHTML() !== before) {
          lastSavedRef.current = html || STARTER_CONTENT;
          useDraftStore.getState().markSnapshotSaved(note.id, html || STARTER_CONTENT);
          setContentReady(true);
          return;
        }
        if (html) {
          const options = noteParseOptions(html);
          editor.commands.setContent(html, false, options);
          viewEditor?.commands.setContent(html, false, options);
        }
        // The baseline is the editor's own rendering of what was loaded,
        // not the raw file text: Tiptap normalizes HTML (attribute order,
        // empty paragraphs, …), so comparing later edits against the raw
        // text made every rich note look unsaved as soon as it opened.
        const baseline = editor.getHTML();
        lastSavedRef.current = baseline;
        useDraftStore.getState().markSaved(note.id, baseline);
        setContentReady(true);
      });
      return () => {
        cancelled = true;
      };
    } else {
      const baseline = editor.getHTML();
      lastSavedRef.current = baseline;
      useDraftStore.getState().markSaved(note.id, baseline);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, handle, note.id]);

  // Cloud-only notes (no local File System Access handle — this device
  // can't use the API, e.g. Safari/iOS, or the file was never
  // downloaded) pick up edits saved from another device live.
  // useCloudRealtime ignores the echo of our own saves and never fires
  // while there are unsaved local edits, so this can't replace text the
  // person is typing.
  const applyRemote = (remoteHtml: string) => {
    const options = noteParseOptions(remoteHtml);
    editor?.commands.setContent(remoteHtml, false, options);
    viewEditor?.commands.setContent(remoteHtml, false, options);
    const baseline = editor?.getHTML() ?? remoteHtml;
    lastSavedRef.current = baseline;
    useDraftStore.getState().markSaved(note.id, baseline);
  };
  useCloudRealtime(note.id, () => editor?.getHTML() ?? "", applyRemote, () => liveRef.current !== null);
  // Synced local files: bring in newer cloud edits on open (asks if both changed).
  useSyncedPullOnOpen(note, applyRemote, () => liveRef.current !== null);

  // ---- Live collaboration ------------------------------------------------
  /**
   * Merges a collaborator's change into the document as ONE minimal
   * replace of just the region that differs (not a whole-document
   * setContent), so the person's selection, scroll position and undo
   * history all stay intact — undo only ever undoes their own edits.
   */
  function applyExternalHtml(html: string) {
    const ed = editorRef.current;
    if (!ed) return;
    const dom = document.createElement("div");
    dom.innerHTML = html;
    const nextDoc = PMDOMParser.fromSchema(ed.schema).parse(dom, noteParseOptions(html));
    const { state } = ed;
    const start = state.doc.content.findDiffStart(nextDoc.content);
    if (start == null) return;
    const end = state.doc.content.findDiffEnd(nextDoc.content);
    if (!end) return;
    let endA = end.a;
    let endB = end.b;
    const overlap = start - Math.min(endA, endB);
    if (overlap > 0) {
      endA += overlap;
      endB += overlap;
    }
    const tr = state.tr.replace(start, endA, nextDoc.slice(start, endB));
    tr.setMeta("addToHistory", false);
    ed.view.dispatch(tr);
  }

  const { session, live } = useCollabSession({
    note,
    enabled: contentReady && !!editor,
    createStrategy: () => createTextStrategy({ getText: () => editorRef.current?.getHTML() ?? "", setText: applyExternalHtml }),
    isDirty: () => useDraftStore.getState().isDirty(note.id),
    localBaseline: () => useDraftStore.getState().savedContent[note.id] ?? null,
  });
  sessionRef.current = session;
  liveRef.current = live;
  const collab = useSessionSnapshot(live);
  const remoteCursors = useSessionCursors(session);
  const colorFor = usePeerColor();
  const isSharedWithMe = isCollabNoteId(note.id);
  const readOnly =
    collabReadOnly(collab, isSharedWithMe) || (isSharedWithMe && !collab && collabNotePermission(note.id) === "viewer");

  // Keep other people's cursors attached to the same text as the document
  // changes (anyone's edit), and tell them where ours is.
  useEffect(() => {
    if (!editor) return;
    const onTransaction = ({ transaction }: { transaction: import("@tiptap/pm/state").Transaction }) => {
      if (!transaction.docChanged) return;
      sessionRef.current?.updateCursors((d) => {
        const c = d as { a: number; h: number };
        return { a: transaction.mapping.map(c.a), h: transaction.mapping.map(c.h) };
      });
    };
    const onSelection = () => {
      const { anchor, head } = editor.state.selection;
      sessionRef.current?.sendCursor({ a: anchor, h: head });
    };
    editor.on("transaction", onTransaction);
    editor.on("selectionUpdate", onSelection);
    return () => {
      editor.off("transaction", onTransaction);
      editor.off("selectionUpdate", onSelection);
    };
  }, [editor]);

  const cursorMarks: RemoteCursorMark[] = useMemo(() => {
    if (!collab) return [];
    return remoteCursors.map((c) => {
      const peer = collab.peers.find((p) => p.clientId === c.clientId);
      const d = c.data as { a: number; h: number };
      return { key: c.clientId, anchor: d.a, head: d.h, color: colorFor(c.userId, peer?.color), name: peer?.name ?? "Someone" };
    });
  }, [remoteCursors, collab, colorFor]);

  useEffect(() => {
    if (!editor) return;
    const frame = requestAnimationFrame(() => {
      if (editor.isDestroyed) return;
      editor.view.dispatch(editor.state.tr.setMeta(remoteCursorsKey, cursorMarks).setMeta("addToHistory", false));
    });
    return () => cancelAnimationFrame(frame);
  }, [editor, cursorMarks]);

  useEffect(() => {
    // View-only (or access removed): there's nothing to edit, so show the
    // reading view instead of a disabled editor with a toolbar.
    if (readOnly && mode !== "view") setMode("view");
  }, [readOnly, mode]);

  // A file just made: the cursor is in it, ready to type.
  const focusAtEndNoteId = useUIStore((s) => s.focusAtEndNoteId);
  useEffect(() => {
    if (focusAtEndNoteId !== note.id || !contentReady || !editor) return;
    editor.commands.focus("end");
    useUIStore.getState().clearFocusAtEnd();
  }, [focusAtEndNoteId, note.id, contentReady, editor]);

  // Register Ctrl+S / autosave for whichever note is currently mounted.
  // Each pass snapshots the document as it is when the pass starts, writes
  // THAT, and afterwards only records "this snapshot is stored" — it never
  // sets or restores editor content, and if the document changed while the
  // write was in flight the note stays marked unsaved until the newer
  // content has been saved too (useActiveEditorStore runs the follow-up).
  useEffect(() => {
    const unregister = registerSave(note.id, async () => {
      if (!editor) return;
      const html = editor.getHTML();
      const live = liveRef.current;
      if (live) {
        // A shared note: the shared copy is saved through the live session
        // (which merges with everyone else's edits) instead of the plain
        // cloud-sync push. The owner's own local file is still written.
        if (live.getSnapshot().status === "revoked") return;
        if (!live.canEdit) {
          useDraftStore.getState().markSnapshotSaved(note.id, html);
          return;
        }
        if (handle && html !== lastSavedRef.current) {
          await writeFile(handle, html);
          lastSavedRef.current = html;
        }
        const ok = await live.persist(html);
        if (ok || handle) useDraftStore.getState().markSnapshotSaved(note.id, html);
        setCloudSaveError(ok ? null : live.getSnapshot().error);
        return;
      }
      if (html === lastSavedRef.current) {
        useDraftStore.getState().markSnapshotSaved(note.id, html);
        return;
      }
      if (isCloudNoteId(note.id)) {
        const result = await pushCloudOnlyNote(note.id, note.type, html);
        setCloudSaveError(result.ok ? null : result.reason);
        if (result.ok) {
          lastSavedRef.current = html;
          useDraftStore.getState().markSnapshotSaved(note.id, html);
        }
        return;
      }
      if (handle) await writeFile(handle, html);
      else await setNoteContent(note.id, html);
      lastSavedRef.current = html;
      useDraftStore.getState().markSnapshotSaved(note.id, html);
      if (note.workspaceId) useSyncStore.getState().pushIfSynced(note.workspaceId, note, html);
    });
    return unregister;
  }, [editor, handle, note.id, note.workspaceId, note.path, note.type, registerSave, setNoteContent]);

  useEffect(() => {
    // Not editable until the file has loaded: typing into the placeholder
    // content would be saved over the real file.
    // `false`: don't emit an "update" — that would record the editor's
    // still-empty content as a draft before the file has loaded, and the
    // next pass of the load effect would then skip the read and autosave
    // the empty document over the file.
    editor?.setEditable(mode !== "view" && !readOnly && contentReady, false);
  }, [mode, editor, readOnly, contentReady]);

  // Converts a quick action's plain-text result into minimal HTML so it
  // slots into the rich doc as real paragraphs instead of one run-on text
  // node — blank lines become paragraph breaks, single newlines become
  // line breaks within a paragraph.
  function textToHTML(text: string): string {
    const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return text
      .split(/\n\n+/)
      .map((para) => `<p>${escape(para).replace(/\n/g, "<br>")}</p>`)
      .join("");
  }

  function applyAIResult(result: string, mode: AIApplyMode) {
    if (!editor) return;
    const { from, to } = editor.state.selection;
    const html = textToHTML(result);
    if (mode === "replace") editor.chain().focus().insertContentAt({ from, to }, html).run();
    else if (mode === "insert-below") editor.chain().focus().insertContentAt(to, html).run();
    else editor.chain().focus().insertContentAt(from, html).run();
    setSelectionRect(null);
    setSelectedText("");
  }

  // Lets the TopBar quick-actions menu act on this note without knowing
  // it's a Tiptap document underneath — mirrors what MarkdownEditor
  // registers for plain-text notes.
  useEffect(() => {
    if (!editor) return;
    registerAITarget(note.id, {
      getSelection: () => {
        const { from, to } = editor.state.selection;
        return { text: editor.state.doc.textBetween(from, to, "\n"), hasSelection: from !== to };
      },
      getWholeText: () => editor.getText(),
      applyResult: applyAIResult,
    });
    return () => registerAITarget(note.id, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, note.id]);

  // Floating selection toolbar: track the current selection's screen
  // position via Tiptap's own coordsAtPos rather than the DOM Selection
  // API, since it stays accurate across Tiptap's virtual rendering.
  useEffect(() => {
    if (!editor) return;
    const updateSelection = () => {
      const { from, to } = editor.state.selection;
      if (from === to) {
        setSelectionRect(null);
        setSelectedText("");
        return;
      }
      const text = editor.state.doc.textBetween(from, to, "\n");
      const coords = editor.view.coordsAtPos(from);
      setSelectedText(text);
      setSelectionRect(new DOMRect(coords.left, coords.top, 1, coords.bottom - coords.top));
    };
    editor.on("selectionUpdate", updateSelection);
    return () => {
      editor.off("selectionUpdate", updateSelection);
    };
  }, [editor]);

  // Redraw the links when which ones are broken changes.
  useEffect(() => {
    if (editor && !editor.isDestroyed) refreshNoteLinks(editor.view);
  }, [editor, missingLinks]);

  // Typing "[[" opens the note list; the outline follows the headings.
  useEffect(() => {
    if (!editor) return;
    const watchLink = () => {
      const { $from, empty, from } = editor.state.selection;
      if (!empty || !editor.isEditable) return closeLinkSuggest();
      const query = typingLinkQuery($from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc"));
      if (query === null) return closeLinkSuggest();
      const c = editor.view.coordsAtPos(from);
      updateLinkSuggest(query, new DOMRect(c.left, c.top, 1, c.bottom - c.top));
    };
    const readHeadings = () => {
      const found: OutlineHeading[] = [];
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === "heading") found.push({ level: Number(node.attrs.level) || 1, text: node.textContent, at: pos });
        return node.type.name !== "heading";
      });
      setHeadings(found.filter((h) => h.text.trim()));
      const names = linkNamesIn(editor.state.doc.textBetween(0, editor.state.doc.content.size, "\n", "\n")).sort();
      setLinkNamesKey(JSON.stringify(names));
    };
    // Any change to the text, including the note being loaded (which
    // doesn't count as an "update"), can change the headings.
    const onTransaction = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (transaction.docChanged) readHeadings();
    };
    readHeadings();
    editor.on("selectionUpdate", watchLink);
    editor.on("update", watchLink);
    editor.on("transaction", onTransaction);
    editor.on("blur", closeLinkSuggest);
    return () => {
      editor.off("selectionUpdate", watchLink);
      editor.off("update", watchLink);
      editor.off("transaction", onTransaction);
      editor.off("blur", closeLinkSuggest);
    };
  }, [editor, updateLinkSuggest, closeLinkSuggest]);

  function jumpToHeading(h: OutlineHeading) {
    if (!editor) return;
    const dom = editor.view.nodeDOM(h.at) as HTMLElement | null;
    dom?.scrollIntoView({ block: "start", behavior: "smooth" });
    if (editor.isEditable) editor.commands.setTextSelection(h.at + 1);
  }

  // ---- Link dialog wiring ----
  function getLinkContext() {
    if (!editor) return { href: "", text: "", isEditingExisting: false };
    const isActive = editor.isActive("link");
    if (isActive) {
      const range = getMarkRange(editor.state.selection.$from, editor.schema.marks.link);
      if (range) {
        return {
          href: (editor.getAttributes("link").href as string) || "",
          text: editor.state.doc.textBetween(range.from, range.to),
          isEditingExisting: true,
        };
      }
    }
    const { from, to } = editor.state.selection;
    return { href: "", text: editor.state.doc.textBetween(from, to), isEditingExisting: false };
  }

  function applyLink({ href, text }: { href: string; text: string }) {
    if (!editor) return;
    const chain = editor.chain().focus();
    if (editor.isActive("link")) {
      const range = getMarkRange(editor.state.selection.$from, editor.schema.marks.link);
      if (range) chain.setTextSelection(range);
    }
    chain
      .insertContent({ type: "text", text: text || href, marks: [{ type: "link", attrs: { href } }] })
      .run();
  }

  function removeLink() {
    editor?.chain().focus().extendMarkRange("link").unsetLink().run();
  }

  // ---- Color picker wiring (inline text color) ----
  const currentColor = (editor?.getAttributes("textStyle").color as string) || null;

  function applyColor(hex: string) {
    editor?.chain().focus().setColor(hex).run();
  }

  function clearColor() {
    editor?.chain().focus().unsetColor().run();
  }

  const linkContext = linkDialogOpen ? getLinkContext() : null;
  const isSplit = mode === "split";

  return (
    <div className="flex h-full flex-col border border-line dark:border-lineDark rounded-md overflow-hidden">
      <div className="flex items-center justify-between border-b border-line dark:border-lineDark bg-white dark:bg-surfaceDark px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <EditableFilename
            title={note.title}
            path={note.path}
            type={note.type}
            onRename={(updates) => renameNote(note.id, updates)}
          />
          {cloudSaveError && (
            <span className="text-xs text-red-600 dark:text-red-400 truncate" data-tip={cloudSaveError}>
              Couldn&apos;t save to the cloud.
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {!readOnly && (
            <IconButton label="Edit mode" active={mode === "edit"} onClick={() => setMode("edit")}>
              <Pencil size={15} />
            </IconButton>
          )}
          <IconButton label="View mode" active={mode === "view"} onClick={() => setMode("view")}>
            <Eye size={15} />
          </IconButton>
          {!readOnly && (
            <IconButton label="Edit and view side by side" active={isSplit} onClick={() => setMode("split")}>
              <SquareSplitHorizontal size={15} />
            </IconButton>
          )}
          <OutlineButton open={outlineOpen} onToggle={() => setOutlineOpen(!outlineOpen)} />
          <ExportPdfButton
            run={() => {
              if (!editor) return;
              const dom = editor.view.dom;
              return printToPdf({
                title: note.title,
                bodyHtml: `<div class="max-w-2xl mx-auto space-y-4">${snapshotHtml(dom)}</div>`,
                background: visibleBackground(dom),
                page: "document",
              });
            }}
          />
          {!isBrowserNote(note) && (
            <>
              <div className="w-px h-5 bg-line dark:bg-lineDark mx-1" />
              <PresenceBar session={live} />
              <ShareButton target={{ kind: "note", note }} />
            </>
          )}
        </div>
      </div>
      <CollabBanner snapshot={collab} isSharedWithMe={isSharedWithMe} />
      <LinkMessage message={linkMessage} onClose={clearLinkMessage} />

      {mode !== "view" && !readOnly && (
        <RichNoteToolbar
          editor={editor}
          onOpenLink={() => setLinkDialogOpen(true)}
          onOpenColor={() => setColorPickerOpen(true)}
        />
      )}

      <div className={`flex-1 min-h-0 overflow-hidden flex zn-scroll ${isSplit ? "divide-x divide-line dark:divide-lineDark" : ""}`}>
        <div className="flex-1 min-h-0 min-w-0 overflow-auto zn-scroll bg-paper dark:bg-paperDark">
          <div className="max-w-2xl mx-auto p-8 space-y-4">
            <EditorContent editor={editor} />
          </div>
        </div>

        {isSplit && (
          <div className="flex-1 min-h-0 min-w-0 overflow-auto zn-scroll bg-paper dark:bg-paperDark">
            <div className="max-w-2xl mx-auto p-8">
              <p className="text-[11px] text-graphite dark:text-graphiteDark mb-3">
                View mode
              </p>
              <EditorContent editor={viewEditor} />
            </div>
          </div>
        )}
        {outlineOpen && <OutlinePanel headings={headings} onJump={(h) => jumpToHeading(h)} onClose={() => setOutlineOpen(false)} />}
      </div>
      {linkPopup}
      <BacklinksFooter note={note} />

      {!AI_MAINTENANCE_MODE && mode !== "view" && (
        <SelectionToolbar
          anchorRect={selectionRect}
          provider={quickActionsProvider}
          apiKey={quickActionsApiKey}
          model={quickActionsModels[quickActionsProvider]}
          thinkingLevel={quickActionsThinkingLevel}
          selectedText={selectedText}
          onApply={(mode, result) => applyAIResult(result, mode)}
          onClose={() => {
            setSelectionRect(null);
            setSelectedText("");
          }}
        />
      )}

      {editor && (
        <LinkDialog
          open={linkDialogOpen}
          onClose={() => setLinkDialogOpen(false)}
          initialHref={linkContext?.href}
          initialText={linkContext?.text}
          isEditingExisting={linkContext?.isEditingExisting ?? false}
          onSubmit={applyLink}
          onRemove={removeLink}
        />
      )}

      <ColorPicker
        open={colorPickerOpen}
        onClose={() => setColorPickerOpen(false)}
        currentColor={currentColor}
        onSelect={applyColor}
        onClear={clearColor}
      />
    </div>
  );
}
