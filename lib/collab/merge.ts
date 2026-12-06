import DiffMatchPatch from "diff-match-patch";
import type { CanvasElement } from "@/lib/canvas/types";

/**
 * Merging for simultaneous edits.
 *
 * Text (markdown, plain text, rich-note HTML): edits travel as
 * diff-match-patch patches. A patch carries a little surrounding context
 * and is applied by fuzzy match, so two people editing different parts of
 * a note both keep their changes. When the same spot really was changed
 * two ways and a patch can't be placed, the newer local version wins
 * (last-write-wins).
 *
 * Canvas: merged per element (by id) — different elements never conflict;
 * the same element edited twice keeps the last write.
 */
const dmp = new DiffMatchPatch();
dmp.Diff_Timeout = 0.2;
dmp.Match_Threshold = 0.4;
dmp.Patch_DeleteThreshold = 0.5;

export function makeTextPatch(from: string, to: string): string {
  return dmp.patch_toText(dmp.patch_make(from, to));
}

export function applyTextPatch(text: string, patch: string): { text: string; ok: boolean } {
  const [result, applied] = dmp.patch_apply(dmp.patch_fromText(patch), text);
  return { text: result, ok: applied.every(Boolean) };
}

/**
 * Replays the edits that turned `base` into `mine` on top of `theirs`.
 *
 * Each patch's expected position is translated exactly from `base` into
 * `theirs` coordinates (via a diff of the two) before applying, instead of
 * trusting raw character offsets. Without that, text with repeated lines
 * (checklists, blank lines, boilerplate) can have an edit land on the
 * wrong — identical — line whenever the other side has added or removed
 * text above it.
 */
export function rebaseText(base: string, mine: string, theirs: string): { text: string; ok: boolean } {
  if (mine === base) return { text: theirs, ok: true };
  if (theirs === base) return { text: mine, ok: true };
  const patches = dmp.patch_make(base, mine);
  const map = makeOffsetMapper(base, theirs);
  for (const p of patches as unknown as { start1: number; start2: number }[]) {
    // start2 also carries the shift from earlier patches in this set.
    const shift = p.start2 - p.start1;
    p.start2 = map(p.start1) + shift;
  }
  const [result, applied] = dmp.patch_apply(patches, theirs);
  return { text: result, ok: applied.every(Boolean) };
}

/** Three-way merge: `mine` and `theirs` both started from `base`. A true
 *  same-spot conflict that can't be merged keeps `mine` (last write wins). */
export function merge3Text(base: string, mine: string, theirs: string): string {
  if (mine === theirs || theirs === base) return mine;
  if (mine === base) return theirs;
  const { text, ok } = rebaseText(base, mine, theirs);
  return ok ? text : mine;
}

/** Maps a character offset in `before` to where it lands in `after`. */
export function makeOffsetMapper(before: string, after: string): (offset: number) => number {
  if (before === after) return (o) => o;
  const diffs = dmp.diff_main(before, after);
  return (offset) => dmp.diff_xIndex(diffs, Math.max(0, Math.min(offset, before.length)));
}

/** Small, fast content fingerprint (FNV-1a + length) for "do we agree?" checks. */
export function hashContent(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(36)}.${text.length}`;
}

// ---------------------------------------------------------------------
// Canvas
// ---------------------------------------------------------------------

export interface CanvasOps {
  upserts: CanvasElement[];
  deletes: string[];
  /** Full z-order, only when it changed. */
  order?: string[];
}

type Same = (a: CanvasElement, b: CanvasElement) => boolean;
const sameRef: Same = (a, b) => a === b;
const sameJson: Same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

export function diffCanvas(prev: CanvasElement[], next: CanvasElement[], same: Same = sameRef): CanvasOps | null {
  const prevById = new Map(prev.map((el) => [el.id, el]));
  const nextIds = new Set(next.map((el) => el.id));
  const upserts = next.filter((el) => {
    const old = prevById.get(el.id);
    return !old || !same(old, el);
  });
  const deletes = prev.filter((el) => !nextIds.has(el.id)).map((el) => el.id);
  const kept = prev.filter((el) => nextIds.has(el.id)).map((el) => el.id);
  const keptSet = new Set(kept);
  const expected = [...kept, ...next.filter((el) => !keptSet.has(el.id)).map((el) => el.id)];
  const actual = next.map((el) => el.id);
  const orderChanged = expected.some((id, i) => id !== actual[i]);
  if (upserts.length === 0 && deletes.length === 0 && !orderChanged) return null;
  return { upserts, deletes, order: orderChanged ? actual : undefined };
}

/** Applies ops, reusing the op's element objects (so a shadow copy and the
 *  live canvas that both receive the same op stay reference-equal). */
export function applyCanvasOps(elements: CanvasElement[], ops: CanvasOps): CanvasElement[] {
  const deleted = new Set(ops.deletes);
  const upsertById = new Map(ops.upserts.map((el) => [el.id, el]));
  const result: CanvasElement[] = [];
  for (const el of elements) {
    if (deleted.has(el.id)) continue;
    const replacement = upsertById.get(el.id);
    if (replacement) {
      result.push(replacement);
      upsertById.delete(el.id);
    } else {
      result.push(el);
    }
  }
  upsertById.forEach((el) => result.push(el));
  if (ops.order) {
    const index = new Map(ops.order.map((id, i) => [id, i]));
    result.sort((a, b) => (index.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (index.get(b.id) ?? Number.MAX_SAFE_INTEGER));
  }
  return result;
}

export function merge3CanvasElements(base: CanvasElement[], mine: CanvasElement[], theirs: CanvasElement[], same: Same = sameRef): CanvasElement[] {
  const ops = diffCanvas(base, mine, same);
  return ops ? applyCanvasOps(theirs, ops) : theirs;
}

/** Three-way merge of whole serialized canvas documents (used when a save
 *  finds the stored copy changed underneath it). */
export function merge3CanvasJson(base: string, mine: string, theirs: string): string {
  if (mine === theirs || theirs === base) return mine;
  try {
    const b = JSON.parse(base || "{}");
    const m = JSON.parse(mine);
    const t = JSON.parse(theirs || "{}");
    const merged = merge3CanvasElements(b.elements ?? [], m.elements ?? [], t.elements ?? [], sameJson);
    return JSON.stringify({ ...t, ...m, elements: merged });
  } catch {
    return mine;
  }
}
