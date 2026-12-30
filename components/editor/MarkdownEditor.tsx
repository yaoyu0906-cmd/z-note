"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useMarkdownHtml } from "@/lib/safeHtml";
import { useGhostText } from "@/lib/ai/useGhostText";
import type { Provider } from "@/lib/ai/providers";
import type { ThinkingLevel } from "@/lib/types/ai";
import { EditableFilename } from "@/components/editor/EditableFilename";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useRenameNote } from "@/lib/useRenameNote";
import { TextHistory } from "@/lib/textHistory";
import { useActiveEditorStore } from "@/lib/store/useActiveEditorStore";
import { useAIEditorBridge, type AIApplyMode } from "@/lib/store/useAIEditorBridge";
import { useSettingsStore } from "@/lib/store/useSettingsStore";
import { useApiKeyStore } from "@/lib/store/useApiKeyStore";
import { readFile, writeFile, pickSaveLocation } from "@/lib/fs/fileSystemAccess";
import { highlightToReact, trailingLineFiller } from "@/lib/editor/highlightToReact";
import { getTextareaSelectionRect } from "@/lib/editor/caretPosition";
import { SCRATCH_PAD_NOTE_ID } from "@/lib/scratchPad";
import { useSyncStore } from "@/lib/store/useSyncStore";
import { useDraftStore } from "@/lib/store/useDraftStore";
import { useDraftFromOtherPane } from "@/lib/useDraftFromOtherPane";
import { isCloudNoteId, pushCloudOnlyNote } from "@/lib/cloudNote";
import { useCloudRealtime } from "@/lib/useCloudRealtime";
import { useSyncedPullOnOpen } from "@/lib/useSyncedPullOnOpen";
import { AI_MAINTENANCE_MODE } from "@/lib/ai/maintenance";
import { SelectionToolbar } from "@/components/ai/SelectionToolbar";
import { isBrowserNote } from "@/lib/fs/browserNotes";
import { ShareButton } from "@/components/collab/ShareButton";
import { PresenceBar, usePeerColor } from "@/components/collab/PresenceBar";
import { TextRemoteCursors, type TextCursorMark } from "@/components/collab/TextRemoteCursors";
import { CollabBanner } from "@/components/collab/CollabBanner";
import { useCollabSession, useSessionCursors, useSessionSnapshot, collabReadOnly } from "@/lib/collab/useCollab";
import { createTextStrategy } from "@/lib/collab/strategies";
import { makeOffsetMapper } from "@/lib/collab/merge";
import { isCollabNoteId } from "@/lib/collab/ids";
import { collabNotePermission } from "@/lib/collab/collabNote";
import type { CollabSession } from "@/lib/collab/session";
import type { Note } from "@/lib/types/note";
import { linkAt, linkifyHtml, linkNamesIn, SCRATCH_PAD_LINK_HINT, typingLinkQuery } from "@/lib/noteLinks";
import { BacklinksFooter, LinkMessage, useLinkSuggest, useMissingLinks, useOpenNoteLink } from "@/components/editor/NoteLinks";
import { ExportPdfButton } from "@/components/editor/ExportPdfButton";
import { printToPdf, visibleBackground } from "@/lib/exportPdf";
import { OutlineButton, OutlinePanel, markdownHeadings, useOutlineOpen, type OutlineHeading } from "@/components/editor/OutlinePanel";
import { useUIStore } from "@/lib/store/useUIStore";
import { templateHint } from "@/lib/capture/names";
import { findTasks, taskListHtml, toggleTask } from "@/lib/editor/taskList";

/** Rendered-markdown styling, shared with the view-only link page. */
export const MARKDOWN_PROSE_CLASSES =
  "zn-md p-4 prose prose-sm dark:prose-invert max-w-none overflow-auto h-full zn-scroll " +
  "prose-headings:text-ink dark:prose-headings:text-inkDark " +
  "prose-h1:text-2xl prose-h1:font-bold " +
  "prose-h2:text-xl prose-h2:font-semibold prose-h2:mt-6 " +
  "prose-h3:text-base prose-h3:font-semibold prose-h3:mt-4 " +
  "prose-p:text-ink dark:prose-p:text-inkDark " +
  "prose-a:text-blue-600 dark:prose-a:text-blue-400 prose-a:underline " +
  "prose-strong:text-ink dark:prose-strong:text-inkDark " +
  "prose-code:text-accent dark:prose-code:text-accentDark prose-code:before:content-none prose-code:after:content-none " +
  "prose-pre:bg-paper dark:prose-pre:bg-paperDark prose-pre:border prose-pre:border-line dark:prose-pre:border-lineDark " +
  "prose-blockquote:border-l-accent dark:prose-blockquote:border-l-accentDark prose-blockquote:text-graphite dark:prose-blockquote:text-graphiteDark " +
  "prose-hr:border-line dark:prose-hr:border-lineDark " +
  "prose-li:text-ink dark:prose-li:text-inkDark";

interface MarkdownEditorProps {
  note: Note;
  handle?: FileSystemFileHandle;
  initialContent?: string;
  provider: Provider;
  apiKey: string | null;
  model: string;
  thinkingLevel?: ThinkingLevel;
}

type ViewMode = "code" | "preview";

export function MarkdownEditor({
  note,
  handle,
  initialContent,
  provider,
  apiKey,
  model,
  thinkingLevel,
}: MarkdownEditorProps) {
  const [mode, setMode] = useState<ViewMode>("code");
  // Resume an in-progress draft if this note was already open earlier in
  // this session (e.g. the user switched to another tab and back) instead
  // of always starting from the last-saved content — this is what keeps
  // unsaved edits alive across tab switches.
  const [content, setContent] = useState(() => useDraftStore.getState().getDraft(note.id) ?? initialContent ?? "");
  const [cloudSaveError, setCloudSaveError] = useState<string | null>(null);
  const [selectionRect, setSelectionRect] = useState<DOMRect | null>(null);
  const [selectedText, setSelectedText] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const highlightRef = useRef<HTMLPreElement>(null);
  // Only markdown files get the highlight overlay — .txt is plain text by
  // definition, so highlighting it as markdown would be misleading.
  const isMarkdown = note.type === "md";

  const renameNote = useRenameNote();
  const setNoteContent = useWorkspaceStore((s) => s.setNoteContent);
  const registerFileHandle = useWorkspaceStore((s) => s.registerFileHandle);
  const registerSave = useActiveEditorStore((s) => s.registerSave);
  const registerAITarget = useAIEditorBridge((s) => s.registerAITarget);

  // Quick Actions (the floating selection toolbar here) use their own
  // provider/model from Settings → AI, independent of the `provider`/
  // `model`/`apiKey` props above — those back ghost text specifically.
  // See useSettingsStore.ts's quickActionsProvider/quickActionsModels.
  const quickActionsProvider = useSettingsStore((s) => s.quickActionsProvider);
  const quickActionsModels = useSettingsStore((s) => s.quickActionsModels);
  const quickActionsThinkingLevel = useSettingsStore((s) => s.thinkingLevels[s.quickActionsProvider]);
  const quickActionsApiKey = useApiKeyStore((s) => s.keys[quickActionsProvider]) ?? null;

  const { suggestion, request, clear } = useGhostText({ provider, apiKey, model });

  // ---- Links between notes ([[Name]]) and the outline ---------------------
  const { openLink, linkMessage, clearLinkMessage } = useOpenNoteLink(note);
  const { updateLinkSuggest, closeLinkSuggest, handleLinkKey, linkPopup } = useLinkSuggest(note, (target) => {
    // Replace the "[[query" just typed with the full link.
    const el = textareaRef.current;
    if (!el) return;
    const cursor = el.selectionStart;
    const before = contentRef.current.slice(0, cursor);
    const query = typingLinkQuery(before);
    if (query === null) return;
    const start = cursor - query.length - 2;
    const after = contentRef.current.slice(cursor);
    const closing = after.startsWith("]]") ? "" : "]]";
    const next = contentRef.current.slice(0, start) + `[[${target.title}${closing}` + after;
    commitLocal(next);
    const caret = start + target.title.length + 4;
    requestAnimationFrame(() => {
      el.focus();
      el.selectionStart = el.selectionEnd = caret;
    });
  });
  const [outlineOpen, setOutlineOpen] = useOutlineOpen();
  const previewRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // The text in the textarea is always the source of truth. These refs let
  // the save callback read whatever is there *when a save starts* without
  // being re-registered on every keystroke (which used to churn the save
  // registry — and everything subscribed to it — once per character).
  const contentRef = useRef(content);
  contentRef.current = content;
  // The last content known to be safely stored (loaded from, or written
  // to, its backing store) — lets a save skip rewriting identical text.
  const lastSavedRef = useRef<string | null>(null);
  // True once this editor holds its real starting content (a cached draft,
  // the file read from disk, or the loaded cloud/shared copy) — a live
  // collaboration session only starts after that.
  const [contentReady, setContentReady] = useState(() => useDraftStore.getState().hasDraft(note.id) || !handle);

  // ---- Live collaboration ------------------------------------------------
  const sessionRef = useRef<CollabSession | null>(null);
  // The file's live session in whichever split pane holds it (this one's
  // own, or the other pane's): saving, read-only and pausing other remote
  // updates go through it (lib/collab/useCollab.ts).
  const liveRef = useRef<CollabSession | null>(null);
  const cursorsOverlayRef = useRef<HTMLPreElement>(null);
  const pendingSelectionRef = useRef<{ start: number; end: number; dir: "forward" | "backward" | "none" } | null>(null);

  /** Re-maps other people's cursors after the text changed under them. */
  function mapRemoteCursors(prev: string, next: string) {
    const s = sessionRef.current;
    if (!s || prev === next) return;
    const map = makeOffsetMapper(prev, next);
    s.updateCursors((d) => {
      const c = d as { a: number; h: number };
      return { a: map(c.a), h: map(c.h) };
    });
  }

  // Undo/redo of this person's own edits. The browser's own undo is wiped
  // whenever the text is set from code (the other split pane, a
  // collaborator, links renamed), so Z-Note keeps its own.
  const historyRef = useRef<TextHistory | null>(null);
  if (!historyRef.current) historyRef.current = new TextHistory();

  /** Every local edit goes through here: the textarea, Tab, accepting a
   *  suggestion, inserting an AI result, undo and redo. */
  function commitLocal(next: string, fromHistory = false) {
    const prev = contentRef.current;
    if (!fromHistory) historyRef.current?.record(prev, next);
    contentRef.current = next;
    setContent(next);
    useDraftStore.getState().setDraft(note.id, next);
    if (sessionRef.current) {
      mapRemoteCursors(prev, next);
      sessionRef.current.noteLocalChange();
    }
  }

  /** A collaborator's change, merged in. The person's own caret/selection
   *  is carried across so it stays on the same text. */
  function applyExternal(next: string) {
    const prev = contentRef.current;
    if (next === prev) return;
    const el = textareaRef.current;
    if (el && document.activeElement === el) {
      const map = makeOffsetMapper(prev, next);
      pendingSelectionRef.current = { start: map(el.selectionStart), end: map(el.selectionEnd), dir: el.selectionDirection };
    }
    historyRef.current?.mapThrough(prev, next);
    contentRef.current = next;
    setContent(next);
    useDraftStore.getState().setDraft(note.id, next);
    mapRemoteCursors(prev, next);
  }

  /** Ctrl+Z / Ctrl+Y (and the browser's Undo/Redo menu items). */
  function runHistory(kind: "undo" | "redo") {
    const h = historyRef.current;
    if (!h || readOnly) return;
    const result = kind === "undo" ? h.undo(contentRef.current) : h.redo(contentRef.current);
    if (!result) return;
    pendingSelectionRef.current = { start: result.caret, end: result.caret, dir: "none" };
    commitLocal(result.text, true);
  }
  const runHistoryRef = useRef(runHistory);
  runHistoryRef.current = runHistory;
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const onBeforeInput = (e: InputEvent) => {
      if (e.inputType !== "historyUndo" && e.inputType !== "historyRedo") return;
      e.preventDefault();
      runHistoryRef.current(e.inputType === "historyUndo" ? "undo" : "redo");
    };
    el.addEventListener("beforeinput", onBeforeInput);
    return () => el.removeEventListener("beforeinput", onBeforeInput);
  });

  // The same note open in the other split pane: take its edits in (the
  // cursor stays on the same text). A shared note's live session runs in
  // only one of the two panes (lib/collab/liveClaims.ts); when it's this
  // one, the other pane's typing is sent on from here.
  useDraftFromOtherPane(note.id, (draft) => {
    if (draft === contentRef.current) return;
    applyExternal(draft);
    sessionRef.current?.noteLocalChange();
  });

  useLayoutEffect(() => {
    const sel = pendingSelectionRef.current;
    const el = textareaRef.current;
    if (!sel || !el) return;
    pendingSelectionRef.current = null;
    el.setSelectionRange(sel.start, sel.end, sel.dir);
  }, [content]);

  const { session, live } = useCollabSession({
    note,
    enabled: contentReady,
    createStrategy: () => createTextStrategy({ getText: () => contentRef.current, setText: applyExternal }),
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

  function sendMyCursor() {
    const el = textareaRef.current;
    const s = sessionRef.current;
    if (!el || !s) return;
    const backward = el.selectionDirection === "backward";
    s.sendCursor({ a: backward ? el.selectionEnd : el.selectionStart, h: backward ? el.selectionStart : el.selectionEnd });
  }

  const cursorMarks: TextCursorMark[] = useMemo(() => {
    if (!collab) return [];
    return remoteCursors.map((c) => {
      const peer = collab.peers.find((p) => p.clientId === c.clientId);
      const d = c.data as { a: number; h: number };
      return { key: c.clientId, anchor: d.a, head: d.h, color: colorFor(c.userId, peer?.color), name: peer?.name ?? "Someone" };
    });
  }, [remoteCursors, collab, colorFor]);

  // Cloud-only files (no local File System Access handle at all — either
  // this device can't use the API, e.g. Safari/iOS, or the file was
  // simply never downloaded) pick up edits saved from another device
  // live. useCloudRealtime already ignores the echo of our own saves and
  // never fires while there are unsaved local edits, so this can only run
  // when the editor holds nothing the person hasn't saved.
  const applyRemote = (remote: string) => {
    historyRef.current?.clear();
    setContent(remote);
    contentRef.current = remote;
    lastSavedRef.current = remote;
    useDraftStore.getState().markSaved(note.id, remote);
  };
  useCloudRealtime(note.id, () => contentRef.current, applyRemote, () => liveRef.current !== null);
  // Synced local files: bring in newer cloud edits on open (asks if both changed).
  useSyncedPullOnOpen(note, applyRemote, () => liveRef.current !== null);

  // Establish (or confirm) the known-good baseline for this note. If a
  // draft was already cached (see the useState initializer above), the
  // baseline is already set from whenever that draft was first loaded —
  // re-reading disk here would either be redundant or, worse, clobber
  // in-progress edits, so this only runs for a note with no cached draft
  // yet, i.e. genuinely being opened fresh this session.
  useEffect(() => {
    if (useDraftStore.getState().hasDraft(note.id)) {
      lastSavedRef.current = useDraftStore.getState().savedContent[note.id] ?? null;
      return;
    }
    if (handle) {
      // A superseded read (the effect re-ran) must not touch anything.
      let cancelled = false;
      readFile(handle).then((text) => {
        if (cancelled) return;
        lastSavedRef.current = text;
        // The read is asynchronous — if the person has already started
        // typing, their text stays exactly as it is; the disk content only
        // becomes the baseline their edits are measured against.
        if (useDraftStore.getState().hasDraft(note.id)) {
          useDraftStore.getState().markSnapshotSaved(note.id, text);
          setContentReady(true);
          return;
        }
        historyRef.current?.clear();
        setContent(text);
        contentRef.current = text;
        useDraftStore.getState().markSaved(note.id, text);
        setContentReady(true);
      });
      return () => {
        cancelled = true;
      };
    } else {
      lastSavedRef.current = initialContent ?? "";
      useDraftStore.getState().markSaved(note.id, initialContent ?? "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle, note.id]);

  // Opened from a home Daily Note / To-do card: cursor at the end of the
  // text, ready to type. Only once the file's content is in — earlier, the
  // caret would land at 0 in a still-empty box.
  const focusAtEndNoteId = useUIStore((s) => s.focusAtEndNoteId);
  useEffect(() => {
    if (focusAtEndNoteId !== note.id || !contentReady) return;
    if (mode !== "code") {
      setMode("code");
      return; // runs again once the text box is back
    }
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    const end = el.value.length;
    el.setSelectionRange(end, end);
    el.scrollTop = el.scrollHeight;
    useUIStore.getState().clearFocusAtEnd();
  }, [focusAtEndNoteId, note.id, contentReady, mode]);

  // The faint "Type [[ to link" tip in a fresh Daily Note or To-do. Drawn
  // in the highlight layer only, never part of the text or the file.
  const hint = note.hasLocalHandle && isMarkdown ? templateHint(note.path, content) : null;

  // Register Ctrl+S / autosave for whichever note is currently mounted.
  // Each pass takes a snapshot of the text as it is at that moment, writes
  // THAT, and afterwards only records "this snapshot is stored" — it never
  // sets or restores editor text, and a note whose text changed while the
  // write was in flight stays marked unsaved until the newer text has been
  // saved too (useActiveEditorStore runs the follow-up pass).
  //
  // The Scratch Pad is the one case with no file of its own yet — its first
  // save opens the native "Save As" picker instead of the normal silent
  // writeFile/setNoteContent path. Once that succeeds, the handle is
  // registered under this note's id, so every save after that (in this
  // tab, this session) goes through the exact same writeFile(handle, ...)
  // path every other note already uses.
  useEffect(() => {
    const unregister = registerSave(note.id, async () => {
      const snapshot = contentRef.current;
      const live = liveRef.current;
      if (live) {
        // A shared note: the shared copy is saved through the live session
        // (which merges with everyone else's edits) instead of the plain
        // cloud-sync push. The owner's own local file is still written.
        if (live.getSnapshot().status === "revoked") return;
        if (!live.canEdit) {
          // Viewers have nothing of their own to save.
          useDraftStore.getState().markSnapshotSaved(note.id, snapshot);
          return;
        }
        if (handle && snapshot !== lastSavedRef.current) {
          await writeFile(handle, snapshot);
          lastSavedRef.current = snapshot;
        }
        const ok = await live.persist(snapshot);
        if (ok || handle) useDraftStore.getState().markSnapshotSaved(note.id, snapshot);
        setCloudSaveError(ok ? null : live.getSnapshot().error);
        return;
      }
      if (note.id === SCRATCH_PAD_NOTE_ID && !handle) {
        const picked = await pickSaveLocation(`${note.title || "Untitled"}.md`);
        if (!picked) return; // user cancelled — pad stays unsaved/ephemeral
        await writeFile(picked, snapshot);
        registerFileHandle(note.id, picked);
        lastSavedRef.current = snapshot;
        useDraftStore.getState().markSnapshotSaved(note.id, snapshot);
        return;
      }
      if (snapshot === lastSavedRef.current) {
        // Nothing new since the last successful save.
        useDraftStore.getState().markSnapshotSaved(note.id, snapshot);
        return;
      }
      if (isCloudNoteId(note.id)) {
        // No local file at all — this is the cloud-only editing path for
        // devices without File System Access. Save goes straight to
        // Supabase instead of through writeFile/setNoteContent.
        const result = await pushCloudOnlyNote(note.id, note.type, snapshot);
        setCloudSaveError(result.ok ? null : result.reason);
        if (result.ok) {
          lastSavedRef.current = snapshot;
          useDraftStore.getState().markSnapshotSaved(note.id, snapshot);
        }
        return;
      }
      if (handle) await writeFile(handle, snapshot);
      else await setNoteContent(note.id, snapshot);
      lastSavedRef.current = snapshot;
      useDraftStore.getState().markSnapshotSaved(note.id, snapshot);
      // Cloud sync is opt-in per file/folder (Settings → Account, or the
      // file's right-click menu) — this is a no-op unless this exact note
      // was marked for sync.
      if (note.workspaceId) useSyncStore.getState().pushIfSynced(note.workspaceId, note, snapshot);
    });
    return unregister;
  }, [handle, note.id, note.title, note.workspaceId, note.path, note.type, registerSave, setNoteContent, registerFileHandle]);

  // Applies a quick action's result to the live text — the one place both
  // the floating selection toolbar and the TopBar quick-actions menu
  // (via the AI editor bridge below) funnel into, so "replace"/"insert"
  // behave identically no matter which entry point triggered them.
  function applyAIResult(result: string, mode: AIApplyMode) {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? content.length;
    const end = el?.selectionEnd ?? content.length;
    let next: string;
    if (mode === "replace") {
      next = content.slice(0, start) + result + content.slice(end);
    } else if (mode === "insert-below") {
      const needsBreak = content.slice(0, end).length > 0 && !content.slice(0, end).endsWith("\n\n");
      next = content.slice(0, end) + (needsBreak ? "\n\n" : "") + result + content.slice(end);
    } else {
      next = content.slice(0, start) + result + content.slice(start);
    }
    commitLocal(next);
    setSelectionRect(null);
    setSelectedText("");
  }

  // Lets the TopBar quick-actions menu act on this note (selection or
  // whole text) without knowing this is a plain textarea underneath.
  useEffect(() => {
    registerAITarget(note.id, {
      getSelection: () => {
        const el = textareaRef.current;
        if (!el) return { text: "", hasSelection: false };
        const start = el.selectionStart;
        const end = el.selectionEnd;
        return { text: content.slice(start, end), hasSelection: start !== end };
      },
      getWholeText: () => content,
      applyResult: applyAIResult,
    });
    return () => registerAITarget(note.id, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, note.id]);

  function updateSelectionToolbar() {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    if (start === end) {
      setSelectionRect(null);
      setSelectedText("");
      return;
    }
    setSelectedText(content.slice(start, end));
    setSelectionRect(getTextareaSelectionRect(el, start, start));
  }

  function handleSelect() {
    updateSelectionToolbar();
    sendMyCursor();
  }

  function handleChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const next = e.target.value;
    // commitLocal updates the ref right away (not just on the next render)
    // so a save that starts in this same tick snapshots exactly what's on
    // screen.
    commitLocal(next);
    sendMyCursor();
    clear();
    requestAnimationFrame(syncGutterScroll);

    const cursor = e.target.selectionStart;
    const textBeforeCursor = next.slice(0, cursor);
    const linkQuery = typingLinkQuery(textBeforeCursor);
    if (linkQuery !== null) {
      updateLinkSuggest(linkQuery, getTextareaSelectionRect(e.target, cursor, cursor));
      return; // no AI suggestion while picking a note
    }
    closeLinkSuggest();
    request(textBeforeCursor);
  }

  function acceptSuggestion() {
    if (!suggestion || !textareaRef.current) return;
    const el = textareaRef.current;
    const cursor = el.selectionStart;
    const next = content.slice(0, cursor) + suggestion + content.slice(cursor);
    commitLocal(next);
    clear();
  }

  function insertTab() {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const next = content.slice(0, start) + "    " + content.slice(end);
    commitLocal(next);
    requestAnimationFrame(() => {
      el.selectionStart = el.selectionEnd = start + 4;
    });
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (handleLinkKey(e)) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const key = e.key.toLowerCase();
      if (key === "z" || key === "y") {
        e.preventDefault();
        runHistory(key === "y" || e.shiftKey ? "redo" : "undo");
        return;
      }
    }
    if (e.key === "Tab") {
      e.preventDefault();
      if (readOnly) return;
      if (suggestion) acceptSuggestion();
      else insertTab();
    }
  }

  function syncGutterScroll() {
    if (gutterRef.current && textareaRef.current) {
      gutterRef.current.scrollTop = textareaRef.current.scrollTop;
    }
    if (highlightRef.current && textareaRef.current) {
      highlightRef.current.scrollTop = textareaRef.current.scrollTop;
      highlightRef.current.scrollLeft = textareaRef.current.scrollLeft;
    }
    if (cursorsOverlayRef.current && textareaRef.current) {
      cursorsOverlayRef.current.scrollTop = textareaRef.current.scrollTop;
      cursorsOverlayRef.current.scrollLeft = textareaRef.current.scrollLeft;
    }
    setSelectionRect(null); // avoid a stale-positioned toolbar while scrolling
  }

  /** A click in the empty space below the last line puts the cursor at
   *  the very end, like a code editor. (A plain text box would put it on
   *  the last line at the clicked x position, which in a narrow split pane
   *  lands in the middle of a word.) */
  function handleTextMouseDown(e: React.MouseEvent<HTMLTextAreaElement>) {
    if (e.button !== 0 || e.shiftKey || e.detail > 1) return;
    const el = e.currentTarget;
    const style = getComputedStyle(el);
    let contentHeight = el.scrollHeight;
    if (contentHeight <= el.clientHeight) {
      // Shorter than the box: measure the text's own height.
      const height = el.style.height;
      el.style.height = "0px";
      contentHeight = el.scrollHeight;
      el.style.height = height;
    }
    const textBottom = contentHeight - parseFloat(style.paddingBottom || "0");
    const clickY = e.clientY - el.getBoundingClientRect().top + el.scrollTop;
    if (clickY <= textBottom) return;
    e.preventDefault();
    const end = el.value.length;
    el.focus();
    el.setSelectionRange(end, end);
  }

  /** Ctrl/Cmd+click on a [[link]] in the text opens it. */
  function handleTextClick(e: React.MouseEvent<HTMLTextAreaElement>) {
    if (!(e.ctrlKey || e.metaKey)) return;
    const name = linkAt(contentRef.current, e.currentTarget.selectionStart);
    if (name) {
      e.preventDefault();
      void openLink(name);
    }
  }

  /** A click on a link, or on a to-do box, in the preview. */
  function handlePreviewClick(e: React.MouseEvent<HTMLDivElement>) {
    const box = (e.target as HTMLElement).closest<HTMLInputElement>("input[data-zn-task]");
    if (box) {
      // The box itself never flips: the text is edited ("[ ]" <-> "[x]")
      // and the preview redraws from it, so the two can't disagree.
      e.preventDefault();
      if (readOnly || !contentReady) return;
      const boxes = Array.from(previewRef.current?.querySelectorAll("input[type=checkbox]") ?? []);
      const index = boxes.indexOf(box);
      const text = contentRef.current;
      // Only when the boxes on screen and the tasks in the text line up.
      if (index < 0 || boxes.length !== findTasks(text).length) return;
      const next = toggleTask(text, index);
      if (next !== null) {
        // The preview redraws, which would drop keyboard focus: put it back
        // on the same box so Tab / Space carry on from here.
        pendingTaskFocusRef.current = index;
        commitLocal(next);
      }
      return;
    }
    const link = (e.target as HTMLElement).closest<HTMLElement>("a[data-zn-note]");
    if (!link) return;
    e.preventDefault();
    void openLink(link.dataset.znNote ?? "");
  }

  function jumpToHeading(h: OutlineHeading, index: number) {
    if (mode === "preview") {
      const el = previewRef.current?.querySelectorAll("h1, h2, h3, h4, h5, h6")[index];
      el?.scrollIntoView({ block: "start", behavior: "smooth" });
      return;
    }
    const el = textareaRef.current;
    if (!el) return;
    const lines = contentRef.current.split("\n");
    const offset = lines.slice(0, h.at).reduce((n, l) => n + l.length + 1, 0);
    el.focus();
    el.setSelectionRange(offset, offset);
    el.scrollTop = Math.max(0, h.at * 24 - 48);
    syncGutterScroll();
  }

  useLayoutEffect(() => {
    if (cursorsOverlayRef.current && textareaRef.current) {
      cursorsOverlayRef.current.scrollTop = textareaRef.current.scrollTop;
      cursorsOverlayRef.current.scrollLeft = textareaRef.current.scrollLeft;
    }
  }, [cursorMarks, content]);

  const lineCount = Math.max(1, content.split("\n").length);
  // Sanitized: shared notes are written by other people, and raw HTML in
  // markdown must never run as script in this page.
  const previewHtml = useMarkdownHtml(content);
  // [[Name]] becomes a clickable link (after sanitizing).
  const linkNames = useMemo(() => linkNamesIn(content), [content]);
  const missingLinks = useMissingLinks(note, linkNames);
  const isScratchPad = note.id === SCRATCH_PAD_NOTE_ID;
  const linkedHtml = useMemo(
    () => linkifyHtml(previewHtml, missingLinks, isScratchPad ? () => SCRATCH_PAD_LINK_HINT : undefined),
    [previewHtml, missingLinks, isScratchPad]
  );
  // On screen, to-do boxes can be ticked unless the note is read-only (the
  // PDF export keeps the plain, disabled boxes).
  const previewScreenHtml = useMemo(() => taskListHtml(linkedHtml, !readOnly, content), [linkedHtml, readOnly, content]);
  const pendingTaskFocusRef = useRef<number | null>(null);
  useLayoutEffect(() => {
    const index = pendingTaskFocusRef.current;
    if (index === null) return;
    pendingTaskFocusRef.current = null;
    previewRef.current?.querySelectorAll<HTMLInputElement>("input[type=checkbox]")[index]?.focus();
  }, [previewScreenHtml]);
  const headings = useMemo(() => (isMarkdown ? markdownHeadings(content) : []), [isMarkdown, content]);

  // The PDF is the Preview, whichever view is showing: same fonts,
  // colors and theme background.
  const exportPdf = () =>
    printToPdf({
      title: note.title,
      bodyHtml: `<div class="${MARKDOWN_PROSE_CLASSES}">${taskListHtml(linkedHtml, false, content)}</div>`,
      background: visibleBackground(rootRef.current),
      page: "document",
    });

  return (
    <div ref={rootRef} className="flex h-full flex-col border border-line dark:border-lineDark rounded-md overflow-hidden">
      <div className="flex items-center justify-between border-b border-line dark:border-lineDark bg-white dark:bg-surfaceDark px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <EditableFilename
            title={note.title}
            path={note.path}
            type={note.type}
            onRename={(updates) => renameNote(note.id, updates)}
          />
          {cloudSaveError && (
            <span
              className="text-xs text-red-600 dark:text-red-400 truncate"
              data-tip={cloudSaveError}
            >
              Couldn&apos;t save to the cloud.
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            className={`text-xs px-2 py-1 rounded ${
              mode === "code"
                ? "bg-accentSoft text-accent dark:bg-accentSoftDark dark:text-accentDark"
                : "text-graphite dark:text-graphiteDark hover:bg-accentSoft dark:hover:bg-accentSoftDark hover:text-ink dark:hover:text-inkDark"
            }`}
            onClick={() => setMode("code")}
          >
            Code
          </button>
          <button
            className={`text-xs px-2 py-1 rounded ${
              mode === "preview"
                ? "bg-accentSoft text-accent dark:bg-accentSoftDark dark:text-accentDark"
                : "text-graphite dark:text-graphiteDark hover:bg-accentSoft dark:hover:bg-accentSoftDark hover:text-ink dark:hover:text-inkDark"
            }`}
            onClick={() => setMode("preview")}
          >
            Preview
          </button>
          {isMarkdown && <OutlineButton open={outlineOpen} onToggle={() => setOutlineOpen(!outlineOpen)} />}
          <ExportPdfButton run={exportPdf} />
          {!isBrowserNote(note) && (
            <>
              <div className="w-px h-5 bg-line dark:bg-lineDark mx-0.5" />
              <PresenceBar session={live} />
              <ShareButton target={{ kind: "note", note }} />
            </>
          )}
        </div>
      </div>
      <CollabBanner snapshot={collab} isSharedWithMe={isSharedWithMe} />
      <LinkMessage message={linkMessage} onClose={clearLinkMessage} />

      <div className="flex flex-1 min-h-0">
      <div className="relative flex-1 min-h-0 min-w-0">
        {mode === "code" ? (
          <>
            <div className="flex h-full">
              <div
                ref={gutterRef}
                className="select-none overflow-hidden text-right pr-2 pl-3 py-4 text-sm font-mono text-graphite dark:text-graphiteDark bg-paper dark:bg-paperDark border-r border-line dark:border-lineDark"
              >
                {Array.from({ length: lineCount }, (_, i) => (
                  <div key={i} className="leading-6">
                    {i + 1}
                  </div>
                ))}
              </div>
              <div className="code-block-view code-overlay relative flex-1">
                {isMarkdown && (
                  <pre
                    ref={highlightRef}
                    aria-hidden
                    style={{ scrollbarGutter: "stable" }}
                    className="pointer-events-none absolute inset-0 overflow-auto zn-scroll p-4 m-0 font-mono text-sm leading-6 whitespace-pre"
                  >
                    <code>
                      {highlightToReact(content, "markdown")}
                      {hint ? (
                        <span className="text-graphite dark:text-graphiteDark opacity-70">{hint}</span>
                      ) : (
                        trailingLineFiller(content)
                      )}
                    </code>
                  </pre>
                )}
                <textarea
                  ref={textareaRef}
                  value={content}
                  onChange={handleChange}
                  onKeyDown={handleKeyDown}
                  onScroll={() => {
                    syncGutterScroll();
                    closeLinkSuggest();
                  }}
                  onSelect={handleSelect}
                  onMouseDown={handleTextMouseDown}
                  onClick={handleTextClick}
                  // Not editable until the file has loaded: typing into the
                  // still-empty box would be saved over the real file.
                  readOnly={readOnly || !contentReady}
                  onBlur={() => {
                    setTimeout(updateSelectionToolbar, 0);
                    closeLinkSuggest();
                  }}
                  spellCheck={false}
                  wrap={isMarkdown ? "off" : undefined}
                  style={isMarkdown ? { scrollbarGutter: "stable" } : undefined}
                  className={
                    isMarkdown
                      ? "relative w-full h-full resize-none p-4 font-mono text-sm leading-6 outline-none bg-transparent text-transparent caret-ink dark:caret-inkDark placeholder:text-graphite dark:placeholder:text-graphiteDark zn-scroll whitespace-pre"
                      : "block w-full h-full resize-none p-4 font-mono text-sm leading-6 outline-none bg-paper dark:bg-paperDark text-ink dark:text-inkDark zn-scroll"
                  }
                  placeholder={readOnly ? "" : contentReady ? "Start writing…" : "Loading…"}
                />
                {cursorMarks.length > 0 && (
                  <TextRemoteCursors ref={cursorsOverlayRef} content={content} marks={cursorMarks} wrap={!isMarkdown} />
                )}
              </div>
            </div>
            {suggestion && (
              <div className="pointer-events-none absolute bottom-2 left-16 text-xs ghost-text font-mono">
                Tab to accept: {suggestion}
              </div>
            )}
            {!AI_MAINTENANCE_MODE && (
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
          </>
        ) : (
          <div
            ref={previewRef}
            onClick={handlePreviewClick}
            className={MARKDOWN_PROSE_CLASSES}
            dangerouslySetInnerHTML={{ __html: previewScreenHtml }}
          />
        )}
      </div>
      {isMarkdown && outlineOpen && (
        <OutlinePanel headings={headings} onJump={jumpToHeading} onClose={() => setOutlineOpen(false)} />
      )}
      </div>
      {linkPopup}
      <BacklinksFooter note={note} />
    </div>
  );
}
