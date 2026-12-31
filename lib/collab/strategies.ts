import { RETRY, type SyncStrategy } from "@/lib/collab/session";
import {
  makeTextPatch,
  applyTextPatch,
  merge3Text,
  diffCanvas,
  applyCanvasOps,
  merge3CanvasElements,
  merge3CanvasJson,
  sameJson,
  containsTextChanges,
  containsCanvasChanges,
  type CanvasOps,
} from "@/lib/collab/merge";
import { parseCanvasDocument } from "@/lib/canvas/useCanvasEditorState";
import type { CanvasElement } from "@/lib/canvas/types";

/**
 * Text strategy (markdown / plain text / rich-note HTML). Keeps a "shadow"
 * — the content as of the last change sent or received — so each flush
 * sends only what THIS person changed since then, and each received patch
 * is applied to both the editor and the shadow (never echoed back).
 */
export function createTextStrategy(adapter: {
  getText: () => string;
  /** Replace the editor's content, keeping the person's cursor where it was. */
  setText: (next: string) => void;
}): SyncStrategy {
  let shadow = "";
  return {
    init(content) {
      shadow = content;
    },
    shared: () => shadow,
    contains: containsTextChanges,
    serialize: () => adapter.getText(),
    key: (content) => content,
    takeLocalChange() {
      const current = adapter.getText();
      if (current === shadow) return null;
      const p = makeTextPatch(shadow, current);
      shadow = current;
      return { p };
    },
    applyRemoteChange(change) {
      const { p } = change as { p: string };
      const local = adapter.getText();
      const hadUnsent = local !== shadow;
      // The sender's patch is in shadow coordinates (we agree on the shadow),
      // so it goes onto the shadow first. Then this person's not-yet-sent
      // edits are merged with that — rather
      // than applying the patch to the local text, whose positions are
      // shifted by those unsent edits.
      const nextShadow = applyTextPatch(shadow, p).text;
      const nextLocal = hadUnsent ? merge3Text(shadow, local, nextShadow) : nextShadow;
      if (nextLocal !== local) adapter.setText(nextLocal);
      // When nothing local was pending, the shadow is simply what's on screen
      // now (rich text may normalise HTML slightly) — that way the
      // normalisation is never mistaken for an edit and sent back out.
      shadow = hadUnsent ? nextShadow : adapter.getText();
    },
    adoptFull(content) {
      const local = adapter.getText();
      const hadUnsent = local !== shadow;
      const merged = merge3Text(shadow, local, content);
      if (merged !== local) adapter.setText(merged);
      shadow = hadUnsent ? content : adapter.getText();
    },
    setLocalMerged(content) {
      if (content !== adapter.getText()) adapter.setText(content);
    },
    merge3: merge3Text,
  };
}

/**
 * Canvas strategy: changes travel as per-element upserts/deletes, so two
 * people moving different shapes never conflict. The person's own camera
 * (zoom/pan) is never shared or overwritten.
 */
export function createCanvasStrategy(adapter: {
  getElements: () => CanvasElement[];
  applyOps: (ops: CanvasOps) => void;
  replaceElements: (elements: CanvasElement[]) => void;
  serialize: () => string;
}): SyncStrategy {
  let shadow: CanvasElement[] = [];
  // Remote updates reach the screen on the next render; until then the
  // canvas state is one step behind and must not be diffed.
  let remoteAt = 0;
  const settled = () => Date.now() - remoteAt > 120;
  const elementsKey = (els: CanvasElement[]) => JSON.stringify(els);

  return {
    init(content) {
      shadow = parseCanvasDocument(content).elements;
    },
    shared: () => JSON.stringify({ elements: shadow }),
    contains: (origin, copy, later) =>
      containsCanvasChanges(...([origin, copy, later].map((c) => parseCanvasDocument(c).elements) as [CanvasElement[], CanvasElement[], CanvasElement[]])),
    serialize: () => adapter.serialize(),
    key(content) {
      try {
        return JSON.stringify(JSON.parse(content).elements ?? []);
      } catch {
        return content;
      }
    },
    takeLocalChange() {
      if (!settled()) return RETRY;
      const current = adapter.getElements();
      // By content: right after init, no shape is the same object, and an
      // untouched one must not overwrite what someone else did to it.
      const ops = diffCanvas(shadow, current, sameJson);
      shadow = current;
      return ops;
    },
    applyRemoteChange(change) {
      const ops = change as CanvasOps;
      remoteAt = Date.now();
      shadow = applyCanvasOps(shadow, ops);
      adapter.applyOps(ops);
    },
    adoptFull(content) {
      const theirs = parseCanvasDocument(content).elements;
      const merged = merge3CanvasElements(shadow, adapter.getElements(), theirs, sameJson);
      remoteAt = Date.now();
      shadow = theirs;
      adapter.replaceElements(merged);
    },
    setLocalMerged(content) {
      const els = parseCanvasDocument(content).elements;
      remoteAt = Date.now();
      // Reuse the shadow's objects when it's the same content, so this
      // isn't mistaken for "every element changed" on the next flush.
      adapter.replaceElements(elementsKey(els) === elementsKey(shadow) ? shadow : els);
    },
    merge3: merge3CanvasJson,
  };
}
