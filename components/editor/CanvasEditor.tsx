"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CanvasTopBar } from "@/components/editor/canvas/CanvasTopBar";
import { CanvasToolPalette } from "@/components/editor/canvas/CanvasToolPalette";
import { CanvasPropertiesPanel } from "@/components/editor/canvas/CanvasPropertiesPanel";
import { CanvasContextMenu } from "@/components/editor/canvas/CanvasContextMenu";
import { CanvasSurface } from "@/components/editor/canvas/CanvasSurface";
import { CanvasImageViewer } from "@/components/editor/canvas/CanvasImageViewer";
import { useCanvasEditorState, parseCanvasDocument } from "@/lib/canvas/useCanvasEditorState";
import { createImageElement, createFileLinkElement } from "@/lib/canvas/elementFactory";
import { pickFile, getExtension, openLinkedFile, saveFileLinkHandle } from "@/lib/canvas/fileLink";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useRenameNote } from "@/lib/useRenameNote";
import { useActiveEditorStore } from "@/lib/store/useActiveEditorStore";
import { useSettingsStore } from "@/lib/store/useSettingsStore";
import { useSyncStore } from "@/lib/store/useSyncStore";
import { useDraftStore } from "@/lib/store/useDraftStore";
import { useDraftFromOtherPane } from "@/lib/useDraftFromOtherPane";
import { useUIStore } from "@/lib/store/useUIStore";
import { isCloudNoteId, pushCloudOnlyNote } from "@/lib/cloudNote";
import { useCloudRealtime } from "@/lib/useCloudRealtime";
import { useSyncedPullOnOpen } from "@/lib/useSyncedPullOnOpen";
import { readFile, writeFile } from "@/lib/fs/fileSystemAccess";
import { eventToKeyString } from "@/lib/keyboard/keyString";
import { AI_MAINTENANCE_MODE } from "@/lib/ai/maintenance";
import { CanvasAIPanel } from "@/components/ai/CanvasAIPanel";
import { isBrowserNote } from "@/lib/fs/browserNotes";
import { ShareButton } from "@/components/collab/ShareButton";
import { PresenceBar, usePeerColor } from "@/components/collab/PresenceBar";
import { CollabBanner } from "@/components/collab/CollabBanner";
import { CanvasRemoteCursors, type CanvasCursorMark } from "@/components/collab/CanvasRemoteCursors";
import { useCollabSession, useSessionCursors, useSessionSnapshot, collabReadOnly } from "@/lib/collab/useCollab";
import { createCanvasStrategy } from "@/lib/collab/strategies";
import { isCollabNoteId } from "@/lib/collab/ids";
import { collabNotePermission } from "@/lib/collab/collabNote";
import { getCombinedBounds, screenToCanvas } from "@/lib/canvas/geometry";
import { canvasSnapshot, printToPdf, visibleBackground } from "@/lib/exportPdf";
import type { CollabSession } from "@/lib/collab/session";
import type { CanvasToolId, FileLinkElement, ImageElement } from "@/lib/canvas/types";
import type { CanvasShortcutAction } from "@/lib/types/shortcuts";
import type { Provider } from "@/lib/ai/providers";
import type { ThinkingLevel } from "@/lib/types/ai";
import type { Note } from "@/lib/types/note";

interface CanvasEditorProps {
  note: Note;
  handle?: FileSystemFileHandle;
  initialContent?: string;
  provider: Provider;
  apiKey: string | null;
  model: string;
  thinkingLevel?: ThinkingLevel;
}

// Every tool-* Canvas shortcut just switches the active tool; file-link and
// image are handled separately below since they open a file picker instead.
const TOOL_ACTION_TO_TOOL: Partial<Record<CanvasShortcutAction, CanvasToolId>> = {
  "tool-move": "move",
  "tool-lasso": "lasso",
  "tool-pan": "pan",
  "tool-text": "text",
  "tool-sticky": "sticky",
  "tool-rectangle": "rectangle",
  "tool-ellipse": "ellipse",
  "tool-diamond": "diamond",
  "tool-arrow": "arrow",
  "tool-line": "line",
  "tool-freehand": "freehand",
  "tool-highlighter": "highlighter",
  "tool-eraser": "eraser",
  "tool-table": "table",
};

export function CanvasEditor({ note, handle, initialContent, provider, apiKey, model, thinkingLevel }: CanvasEditorProps) {
  const renameNote = useRenameNote();
  const setNoteContent = useWorkspaceStore((s) => s.setNoteContent);
  const registerSave = useActiveEditorStore((s) => s.registerSave);
  const canvasSettings = useSettingsStore((s) => s.canvasSettings);
  const canvasShortcuts = useSettingsStore((s) => s.canvasShortcuts);
  const aiPanelOpen = useUIStore((s) => s.aiPanelOpen);
  const setAIPanelOpen = useUIStore((s) => s.setAIPanelOpen);

  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [loadedContent, setLoadedContent] = useState<string | undefined>(initialContent);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [fullscreenImage, setFullscreenImage] = useState<ImageElement | null>(null);
  const [mode, setMode] = useState<"edit" | "view">("edit");
  const [cloudSaveError, setCloudSaveError] = useState<string | null>(null);

  const initialDocument = useRef(
    parseCanvasDocument(useDraftStore.getState().getDraft(note.id) ?? loadedContent ?? "")
  ).current;
  const state = useCanvasEditorState(initialDocument);
  // Always points at the canvas as it is right now, so a save can snapshot
  // it when the save starts without being re-registered on every change.
  const toDocumentRef = useRef(state.toDocument);
  toDocumentRef.current = state.toDocument;
  // The last content known to be safely stored — lets a save skip
  // rewriting identical content.
  const lastSavedRef = useRef<string | null>(null);
  // True once the canvas holds its real starting content.
  const [contentReady, setContentReady] = useState(() => useDraftStore.getState().hasDraft(note.id) || !handle);
  const elementsRef = useRef(state.elements);
  elementsRef.current = state.elements;
  const sessionRef = useRef<CollabSession | null>(null);
  // The file's live session in whichever split pane holds it (this one's
  // own, or the other pane's): saving, read-only and pausing other remote
  // updates go through it (lib/collab/useCollab.ts).
  const liveRef = useRef<CollabSession | null>(null);
  /** True while this pane is writing the shared draft itself, so it
   *  doesn't take its own write for the other split pane's. */
  const writingDraftRef = useRef(false);
  const writeDraft = (write: () => void) => {
    writingDraftRef.current = true;
    try {
      write();
    } finally {
      writingDraftRef.current = false;
    }
  };
  const {
    tool, setTool, selectedIds, selectedElements, style, setStyle,
    deleteElements, duplicateElements, selectAll, clearSelection, reorder,
    undo, redo, canUndo, canRedo, camera, setCamera, gridEnabled, setGridEnabled,
    zoomAt, resetZoom, addElement, updateElement, isDirty, markSaved, toDocument,
    copySelection, pasteAtPoint, pan, hasClipboard,
  } = state;

  // Establish (or confirm) the known-good baseline for this note. Skipped
  // entirely if a draft was already cached — re-reading disk there would
  // either be redundant or clobber in-progress edits.
  useEffect(() => {
    if (useDraftStore.getState().hasDraft(note.id)) {
      lastSavedRef.current = useDraftStore.getState().savedContent[note.id] ?? null;
      return;
    }
    const baseline = loadedContent ?? JSON.stringify(state.toDocument());
    lastSavedRef.current = baseline;
    writeDraft(() => useDraftStore.getState().markSaved(note.id, baseline));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);

  // Mirrors the live canvas document into the shared draft cache whenever
  // it changes — debounced, since a drag can fire many state updates per
  // second — so switching to another tab and back (or the close-tab/
  // beforeunload dirty checks) see the same in-progress edits Canvas's
  // own isDirty already tracks internally.
  const draftDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The elements last taken in from the other split pane (JSON). Until
  // this pane draws something itself they aren't written back (the other
  // pane may have moved on by then, and the echo would undo that).
  const fromOtherPaneRef = useRef<string | null>(null);
  /** Writes what this pane holds to the shared draft now. Saving calls it
   *  too: a save within the 250 ms wait used to clear "unsaved" first, so
   *  the wait was cancelled, the other pane never got the new shapes, and
   *  its next edit wrote them away again. */
  const flushDraft = () => {
    if (draftDebounceRef.current) clearTimeout(draftDebounceRef.current);
    draftDebounceRef.current = null;
    const doc = toDocumentRef.current();
    if (fromOtherPaneRef.current !== null) {
      if (JSON.stringify(doc.elements) === fromOtherPaneRef.current) return;
      fromOtherPaneRef.current = null; // this pane's own change from here on
    }
    writeDraft(() => useDraftStore.getState().setDraft(note.id, JSON.stringify(doc)));
  };
  const flushDraftRef = useRef(flushDraft);
  flushDraftRef.current = flushDraft;
  // Renamed or moved within that wait: the last shapes go along.
  useEffect(
    () =>
      useDraftStore.getState().registerFlush(note.id, () => {
        if (draftDebounceRef.current) flushDraftRef.current();
      }),
    [note.id]
  );
  useEffect(() => {
    if (!isDirty) return;
    if (draftDebounceRef.current) clearTimeout(draftDebounceRef.current);
    draftDebounceRef.current = setTimeout(() => flushDraftRef.current(), 250);
    return () => {
      if (draftDebounceRef.current) clearTimeout(draftDebounceRef.current);
    };
  }, [isDirty, toDocument, note.id]);

  // The same canvas open in the other split pane: take its drawing in.
  // Each pane keeps its own zoom and position. A shared canvas's live
  // session runs in only one of the two panes (lib/collab/liveClaims.ts);
  // when it's this one, the change below reaches collaborators through
  // the "element changes" effect further down.
  useDraftFromOtherPane(note.id, (draft) => {
    if (writingDraftRef.current) return;
    let elements;
    try {
      elements = parseCanvasDocument(draft).elements;
    } catch {
      return;
    }
    const incoming = JSON.stringify(elements);
    if (incoming === JSON.stringify(elementsRef.current)) return;
    fromOtherPaneRef.current = incoming;
    state.replaceElements(elements);
  });

  // Load real file content once the handle resolves (mirrors RichNoteEditor/MarkdownEditor).
  useEffect(() => {
    if (!handle) return;
    let cancelled = false;
    readFile(handle).then((text) => {
      if (cancelled) return;
      if (text) setLoadedContent(text);
      setContentReady(true);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle]);

  // Re-seed the editor state if the loaded content changes after the
  // initial mount (e.g. the handle resolved a moment after first paint,
  // or — for a cloud-only canvas — another device just saved a change).
  // Skipped while there are unsaved local edits, so a late-resolving
  // handle read or an incoming realtime update can never silently
  // overwrite work in progress.
  const seededRef = useRef(loadedContent);
  useEffect(() => {
    if (loadedContent && loadedContent !== seededRef.current) {
      seededRef.current = loadedContent;
      // `isDirty` only knows this editor's own drawing. Unsaved shapes from
      // before it was reopened (another tab, a rename, a move) are in the
      // draft, and the file must not replace those either.
      if (isDirty || useDraftStore.getState().isDirty(note.id)) return;
      const doc = parseCanvasDocument(loadedContent);
      state.loadDocument(doc);
      lastSavedRef.current = loadedContent;
      writeDraft(() => useDraftStore.getState().markSaved(note.id, loadedContent));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadedContent]);

  // Cloud-only canvases (no local File System Access handle) pick up
  // edits saved from another device live, reusing the same "re-seed on
  // loadedContent change" path above rather than a separate mechanism —
  // including its "skip while dirty" guard.
  useCloudRealtime(
    note.id,
    () => JSON.stringify(toDocument()),
    (remoteJson) => setLoadedContent(remoteJson),
    () => liveRef.current !== null
  );
  // Synced local files: bring in newer cloud edits on open (asks if both changed).
  useSyncedPullOnOpen(note, (remoteJson) => setLoadedContent(remoteJson), () => liveRef.current !== null);

  // ---- Live collaboration ------------------------------------------------
  const { session, live } = useCollabSession({
    note,
    enabled: contentReady,
    createStrategy: () =>
      createCanvasStrategy({
        getElements: () => elementsRef.current,
        applyOps: state.applyRemoteOps,
        replaceElements: state.replaceElements,
        serialize: () => JSON.stringify(toDocumentRef.current()),
      }),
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

  // Element changes reach collaborators after they're on screen (so a
  // half-applied remote update is never mistaken for a local edit).
  useEffect(() => {
    session?.noteLocalChange();
  }, [state.elements, session]);

  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    session?.sendCursor({ x: lastPointerRef.current?.x ?? null, y: lastPointerRef.current?.y ?? null, sel: [...selectedIds] });
  }, [selectedIds, session]);

  function handleCollabPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!session) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const p = screenToCanvas(camera, e.clientX - rect.left, e.clientY - rect.top);
    lastPointerRef.current = p;
    session.sendCursor({ x: p.x, y: p.y, sel: [...selectedIds] });
  }

  const cursorMarks: CanvasCursorMark[] = useMemo(() => {
    if (!collab) return [];
    return remoteCursors.map((c) => {
      const peer = collab.peers.find((p) => p.clientId === c.clientId);
      const d = c.data as { x: number | null; y: number | null; sel?: string[] };
      return { key: c.clientId, x: d.x, y: d.y, selection: d.sel ?? [], color: colorFor(c.userId, peer?.color), name: peer?.name ?? "Someone" };
    });
  }, [remoteCursors, collab, colorFor]);

  useEffect(() => {
    // View-only (or access removed): show the read-only view.
    if (readOnly && mode !== "view") setMode("view");
  }, [readOnly, mode]);

  // Register Ctrl+S / autosave. Each pass snapshots the canvas as it is
  // when the pass starts, writes THAT, and afterwards only records "this
  // snapshot is stored" — it never loads or restores a document, and if
  // the canvas changed while the write was in flight it stays marked
  // unsaved until the newer content has been saved too (the registry runs
  // the follow-up pass).
  useEffect(() => {
    const unregister = registerSave(note.id, async () => {
      flushDraftRef.current();
      const json = JSON.stringify(toDocumentRef.current());
      const live = liveRef.current;
      if (live) {
        // A shared canvas: the shared copy is saved through the live
        // session (merged per element with everyone else's edits) instead
        // of the plain cloud-sync push. The owner's local file is still
        // written.
        if (live.getSnapshot().status === "revoked") return;
        if (!live.canEdit) {
          markSaved();
          useDraftStore.getState().markSnapshotSaved(note.id, json);
          return;
        }
        if (handle && json !== lastSavedRef.current) {
          await writeFile(handle, json);
          lastSavedRef.current = json;
        }
        const ok = await live.persist(json);
        if (ok || handle) {
          if (JSON.stringify(toDocumentRef.current()) === json) markSaved();
          useDraftStore.getState().markSnapshotSaved(note.id, json);
        }
        setCloudSaveError(ok ? null : live.getSnapshot().error);
        return;
      }
      if (json === lastSavedRef.current) {
        markSaved();
        useDraftStore.getState().markSnapshotSaved(note.id, json);
        return;
      }
      // Clears the canvas's own "unsaved" flag only if nothing changed
      // while the write was running — otherwise it must stay set so the
      // newer edits still get a draft write and another save.
      const markSavedIfUnchanged = () => {
        if (JSON.stringify(toDocumentRef.current()) === json) markSaved();
      };
      if (isCloudNoteId(note.id)) {
        const result = await pushCloudOnlyNote(note.id, note.type, json);
        setCloudSaveError(result.ok ? null : result.reason);
        if (result.ok) {
          lastSavedRef.current = json;
          markSavedIfUnchanged();
          useDraftStore.getState().markSnapshotSaved(note.id, json);
        }
        return;
      }
      if (handle) await writeFile(handle, json);
      else await setNoteContent(note.id, json);
      lastSavedRef.current = json;
      markSavedIfUnchanged();
      useDraftStore.getState().markSnapshotSaved(note.id, json);
      if (note.workspaceId) useSyncStore.getState().pushIfSynced(note.workspaceId, note, json);
    });
    return unregister;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle, note.id, note.workspaceId, note.path, note.type, registerSave, setNoteContent, markSaved]);

  // Matches RichNoteEditor's view-mode behavior: no stray selection UI
  // (outline/handles) should persist once editing is disabled.
  useEffect(() => {
    if (mode === "view") clearSelection();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const viewportCenterCanvasPoint = useCallback(() => {
    const w = containerRef.current?.clientWidth ?? 0;
    const h = containerRef.current?.clientHeight ?? 0;
    return { x: camera.x + w / 2 / camera.zoom, y: camera.y + h / 2 / camera.zoom };
  }, [camera]);

  const handleInsertImage = useCallback(() => fileInputRef.current?.click(), []);

  const handleFileChosen = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const src = reader.result as string;
        const img = new Image();
        img.onload = () => {
          const maxDim = 320;
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const width = img.width * scale;
          const height = img.height * scale;
          addElement(createImageElement(src, viewportCenterCanvasPoint(), width, height));
          setTool("move");
        };
        img.src = src;
      };
      reader.readAsDataURL(file);
    },
    [addElement, setTool, viewportCenterCanvasPoint]
  );

  const handleInsertFileLink = useCallback(async () => {
    const picked = await pickFile();
    if (!picked) return;
    const fileName = picked.file.name;
    const extension = getExtension(fileName);
    const el = createFileLinkElement(viewportCenterCanvasPoint(), fileName, extension) as FileLinkElement;
    if (picked.handle) {
      try {
        await saveFileLinkHandle(el, picked.handle);
      } catch {
        // IndexedDB unavailable/blocked — the link is still added, it just
        // won't survive a reload without being relocated.
      }
    }
    addElement(el);
    setTool("move");
  }, [addElement, setTool, viewportCenterCanvasPoint]);

  const handleRelocateFileLink = useCallback(
    async (el: FileLinkElement) => {
      const picked = await pickFile();
      if (!picked || !picked.handle) return;
      try {
        await saveFileLinkHandle(el, picked.handle);
      } catch {
        return;
      }
      updateElement(el.id, { fileName: picked.file.name, extension: getExtension(picked.file.name) } as never);
    },
    [updateElement]
  );

  const handleOpenFileLink = useCallback(
    async (el: FileLinkElement) => {
      const result = await openLinkedFile(el);
      if (!result.ok) {
        // Browser sandboxing means a link can outlive access to its target
        // (different session, different machine, permission revoked) — fail
        // quietly rather than throwing, and let the properties panel's
        // "Locate file…" flow recover it.
        handleRelocateFileLink(el);
      }
    },
    [handleRelocateFileLink]
  );

  // Canvas-only keyboard shortcuts, scoped to this editor. Tool/action
  // bindings come from Settings → Canvas (useSettingsStore.canvasShortcuts)
  // rather than a hardcoded map, so every one of them is user-configurable.
  // Ignored while typing in any input/textarea, including the canvas's own
  // inline text- and cell-editing overlays.
  useEffect(() => {
    function isTypingTarget(target: EventTarget | null) {
      const el = target as HTMLElement | null;
      return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
    }

    function handleKeyDown(e: KeyboardEvent) {
      // While a text/sticky/table-cell element is being edited, never treat
      // keystrokes as shortcuts — regardless of what document.activeElement
      // reports. Focus on a <textarea>/<input> inside an SVG
      // <foreignObject> isn't always reliably reflected there (a real,
      // observed timing quirk), so this state check is the only fully
      // trustworthy guard here.
      if (state.editingTextId) return;
      if (!containerRef.current?.contains(document.activeElement) && document.activeElement !== document.body) return;
      if (isTypingTarget(e.target)) return;

      const mod = e.metaKey || e.ctrlKey;
      const keyString = eventToKeyString(e);
      const action = canvasShortcuts.find((s) => s.keys === keyString)?.id;

      // View mode is read-only: only navigation (zoom, arrow-key pan,
      // Escape) is available — no tool switches or mutations.
      if (mode === "view") {
        if (action === "canvas-zoom-in") {
          e.preventDefault();
          zoomAt({ x: (containerRef.current?.clientWidth ?? 0) / 2, y: (containerRef.current?.clientHeight ?? 0) / 2 }, 1.2);
        } else if (action === "canvas-zoom-out") {
          e.preventDefault();
          zoomAt({ x: (containerRef.current?.clientWidth ?? 0) / 2, y: (containerRef.current?.clientHeight ?? 0) / 2 }, 1 / 1.2);
        } else if (action === "canvas-reset-zoom") {
          e.preventDefault();
          resetZoom();
        } else if (!mod && canvasSettings.arrowKeyPanEnabled && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
          e.preventDefault();
          const step = (e.shiftKey ? 3 : 1) * canvasSettings.panAmount;
          // Arrow-key pan moves the camera in the pressed direction (like a
          // scrollbar): Right reveals content further right, so the content
          // itself shifts left on screen — the opposite of the drag-to-pan
          // convention, where content follows the pointer directly.
          const dx = e.key === "ArrowLeft" ? step : e.key === "ArrowRight" ? -step : 0;
          const dy = e.key === "ArrowUp" ? step : e.key === "ArrowDown" ? -step : 0;
          pan(dx, dy);
        }
        return;
      }

      if (action) {
        switch (action) {
          case "canvas-undo":
            e.preventDefault();
            undo();
            return;
          case "canvas-redo":
            e.preventDefault();
            redo();
            return;
          case "canvas-select-all":
            e.preventDefault();
            selectAll();
            return;
          case "canvas-duplicate":
            e.preventDefault();
            duplicateElements(selectedIds);
            return;
          case "canvas-copy":
            e.preventDefault();
            copySelection(selectedIds);
            return;
          case "canvas-paste":
            e.preventDefault();
            pasteAtPoint(viewportCenterCanvasPoint());
            return;
          case "canvas-zoom-in":
            e.preventDefault();
            zoomAt({ x: (containerRef.current?.clientWidth ?? 0) / 2, y: (containerRef.current?.clientHeight ?? 0) / 2 }, 1.2);
            return;
          case "canvas-zoom-out":
            e.preventDefault();
            zoomAt({ x: (containerRef.current?.clientWidth ?? 0) / 2, y: (containerRef.current?.clientHeight ?? 0) / 2 }, 1 / 1.2);
            return;
          case "canvas-reset-zoom":
            e.preventDefault();
            resetZoom();
            return;
          case "canvas-delete":
            if (selectedIds.size > 0) {
              e.preventDefault();
              deleteElements(selectedIds);
            }
            return;
          case "tool-image":
            e.preventDefault();
            handleInsertImage();
            return;
          case "tool-file-link":
            e.preventDefault();
            void handleInsertFileLink();
            return;
          default: {
            const nextTool = TOOL_ACTION_TO_TOOL[action];
            if (nextTool) {
              e.preventDefault();
              setTool(nextTool);
            }
          }
        }
        return;
      }

      if (mod) return; // don't swallow other browser/app shortcuts

      if (e.key === "Escape") {
        clearSelection();
        setTool("move");
        return;
      }
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
        if (selectedIds.size > 0) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
          const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
          selectedElements.forEach((el) => {
            if ("points" in el) {
              updateElement(el.id, { points: el.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) } as never);
            } else {
              updateElement(el.id, { x: el.x + dx, y: el.y + dy } as never);
            }
          });
        } else if (canvasSettings.arrowKeyPanEnabled) {
          e.preventDefault();
          const step = (e.shiftKey ? 3 : 1) * canvasSettings.panAmount;
          // See the view-mode branch above for why these signs are flipped
          // relative to a plain drag-to-pan.
          const dx = e.key === "ArrowLeft" ? step : e.key === "ArrowRight" ? -step : 0;
          const dy = e.key === "ArrowUp" ? step : e.key === "ArrowDown" ? -step : 0;
          pan(dx, dy);
        }
        return;
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    undo, redo, selectAll, duplicateElements, selectedIds, selectedElements, deleteElements,
    clearSelection, setTool, updateElement, zoomAt, resetZoom, state.editingTextId,
    canvasShortcuts, canvasSettings, copySelection, pasteAtPoint, viewportCenterCanvasPoint,
    pan, handleInsertImage, handleInsertFileLink, mode,
  ]);

  // A canvas just made: its tool keys work straight away.
  const focusAtEndNoteId = useUIStore((s) => s.focusAtEndNoteId);
  useEffect(() => {
    if (focusAtEndNoteId !== note.id || !contentReady) return;
    containerRef.current?.querySelector<SVGSVGElement>("svg[data-canvas-surface]")?.focus({ preventScroll: true });
    useUIStore.getState().clearFocusAtEnd();
  }, [focusAtEndNoteId, note.id, contentReady]);

  function handleContextMenu(point: { x: number; y: number }) {
    if (mode === "view") return;
    setContextMenu(point);
  }

  function handleStyleChange(patch: Partial<typeof style>) {
    setStyle((prev) => ({ ...prev, ...patch }));
  }

  function handleElementChange(patch: Record<string, unknown>) {
    selectedElements.forEach((el) => updateElement(el.id, patch as never));
  }

  return (
    <div ref={containerRef} className="flex h-full flex-col border border-line dark:border-lineDark rounded-md overflow-hidden">
      <CanvasTopBar
        note={note}
        onRename={(updates) => renameNote(note.id, updates)}
        mode={mode}
        onModeChange={setMode}
        zoom={camera.zoom}
        onZoomIn={() => zoomAt({ x: (containerRef.current?.clientWidth ?? 0) / 2, y: (containerRef.current?.clientHeight ?? 0) / 2 }, 1.2)}
        onZoomOut={() => zoomAt({ x: (containerRef.current?.clientWidth ?? 0) / 2, y: (containerRef.current?.clientHeight ?? 0) / 2 }, 1 / 1.2)}
        onResetZoom={resetZoom}
        gridEnabled={gridEnabled}
        onToggleGrid={() => setGridEnabled(!gridEnabled)}
        canUndo={mode === "edit" && canUndo}
        canRedo={mode === "edit" && canRedo}
        onUndo={mode === "edit" ? undo : () => {}}
        onRedo={mode === "edit" ? redo : () => {}}
        cloudSaveError={cloudSaveError}
        aiPanelOpen={aiPanelOpen}
        onToggleAIPanel={() => setAIPanelOpen(!aiPanelOpen)}
        onExportPdf={() => {
          const svg = containerRef.current?.querySelector<SVGSVGElement>("svg[data-canvas-surface]");
          if (!svg) return;
          // The whole board on one page, framed to fit every element; an
          // empty board prints what's on screen.
          const shot = canvasSnapshot(svg, getCombinedBounds(state.elements)) ?? {
            html: svg.outerHTML,
            width: svg.clientWidth,
            height: svg.clientHeight,
          };
          return printToPdf({
            title: note.title,
            bodyHtml: shot.html,
            background: visibleBackground(svg),
            page: { width: shot.width, height: shot.height },
          });
        }}
        readOnly={readOnly}
        collabSlot={
          !isBrowserNote(note) && (
            <>
              <div className="w-px h-5 bg-line dark:bg-lineDark mx-1" />
              <PresenceBar session={live} />
              <ShareButton target={{ kind: "note", note }} />
            </>
          )
        }
      />
      <CollabBanner snapshot={collab} isSharedWithMe={isSharedWithMe} />

      <div className="relative flex-1 min-h-0 flex">
        <div className="relative flex-1 min-h-0 min-w-0 bg-paper dark:bg-paperDark" onPointerMove={handleCollabPointerMove}>
          {mode === "edit" && (
            <CanvasToolPalette
              tool={tool}
              onSelectTool={setTool}
              onInsertImage={handleInsertImage}
              onInsertFileLink={handleInsertFileLink}
              shortcuts={canvasShortcuts}
            />
          )}
          <CanvasSurface
            state={state}
            settings={canvasSettings}
            // No drawing until the file has loaded: it would be saved over
            // the real canvas.
            readOnly={mode === "view" || !contentReady}
            onContextMenu={handleContextMenu}
            onOpenFileLink={handleOpenFileLink}
            onViewImageFullscreen={setFullscreenImage}
          />
          <CanvasRemoteCursors marks={cursorMarks} camera={camera} elements={state.elements} />
        </div>

        {mode === "edit" && (
          <CanvasPropertiesPanel
            selectedElements={selectedElements}
            style={style}
            onStyleChange={handleStyleChange}
            onElementChange={handleElementChange}
            onReorder={(direction) => reorder(selectedIds, direction)}
            onDelete={() => deleteElements(selectedIds)}
            onViewImageFullscreen={setFullscreenImage}
            onRelocateFileLink={handleRelocateFileLink}
          />
        )}

        {!AI_MAINTENANCE_MODE && mode === "edit" && aiPanelOpen && (
          <CanvasAIPanel
            provider={provider}
            apiKey={apiKey}
            model={model}
            thinkingLevel={thinkingLevel}
            elements={state.elements}
            selectedElements={selectedElements}
            viewportCenter={viewportCenterCanvasPoint()}
            addElement={addElement}
            updateElement={updateElement}
            onClose={() => setAIPanelOpen(false)}
          />
        )}
      </div>

      {contextMenu && mode === "edit" && (
        <CanvasContextMenu
          position={contextMenu}
          hasSelection={selectedIds.size > 0}
          canPaste={hasClipboard}
          onClose={() => setContextMenu(null)}
          onDuplicate={() => duplicateElements(selectedIds)}
          onDelete={() => deleteElements(selectedIds)}
          onReorder={(direction) => reorder(selectedIds, direction)}
          onSelectAll={selectAll}
          onCopy={() => copySelection(selectedIds)}
          onPaste={() => pasteAtPoint(viewportCenterCanvasPoint())}
        />
      )}

      {fullscreenImage && <CanvasImageViewer element={fullscreenImage} onClose={() => setFullscreenImage(null)} />}

      <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileChosen} className="hidden" />
    </div>
  );
}
