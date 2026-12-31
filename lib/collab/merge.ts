import DiffMatchPatch from "diff-match-patch";
import type { CanvasElement } from "@/lib/canvas/types";

/**
 * Merging for simultaneous edits.
 *
 * Text (markdown, plain text, rich-note HTML): edits travel as
 * diff-match-patch patches. A patch carries a little surrounding context
 * and is applied by fuzzy match, so two people editing different parts of
 * a note both keep their changes. Whole copies (after being away, or when
 * a save finds newer text) are merged exactly, from what they had in common.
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

// Exact differences (the fast mode above may split text more than needed).
const exact = new DiffMatchPatch();
exact.Diff_Timeout = 0;
const exactDiff = (a: string, b: string, ms = 60) => exact.diff_main(a, b, false, Date.now() + ms);

// Copies are compared line by line first, then word by word inside the lines
// that differ. (Letter by letter would match letters of unrelated words and
// cut words up.) An HTML tag is one piece, and so is each character in
// writing without spaces between words.
const LINES = /[^\n]*?(?:<\/(?:p|h[1-6]|li|ul|ol|pre|blockquote|div|td|th|tr|table)>|\n)|[^\n]+/g;
const WORDS =
  /<\/?[a-z][^<>\n]*>|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}])[\p{L}\p{M}\p{N}_])+|[\s\S]/giu;
const split = (text: string, by: RegExp): string[] => text.match(by) ?? [];

type Step = [op: -1 | 0 | 1, pieces: string[]];

/** How to get from one list of pieces to the other. */
function diffPieces(a: string[], b: string[], deadline: number): Step[] {
  const codes = new Map<string, string>();
  const encode = (pieces: string[]) =>
    pieces
      .map((piece) => {
        let code = codes.get(piece);
        if (code === undefined) codes.set(piece, (code = String.fromCharCode(codes.size)));
        return code;
      })
      .join("");
  const [x, y] = [encode(a), encode(b)];
  if (codes.size > 0xffff) return [[-1, a], [1, b]];
  let [i, j] = [0, 0];
  return exact.diff_main(x, y, false, deadline).map(([op, part]): Step => {
    const from = op === 1 ? b.slice(j, j + part.length) : a.slice(i, i + part.length);
    if (op !== 1) i += part.length;
    if (op !== -1) j += part.length;
    return [op as Step[0], from];
  });
}

/** What one person did to `base`, by position in it: text put before that
 *  character, a stretch from there replaced by other text, and which
 *  characters are gone. */
function editsOf(base: string, next: string) {
  const added = new Map<number, string>();
  const replaced = new Map<number, { end: number; text: string }>();
  const removed = new Uint8Array(base.length);
  const deadline = Date.now() + 1000;
  let at = 0;
  let [gone, here]: string[][] = [[], []];
  const flushWords = () => {
    const [was, now] = [gone.join(""), here.join("")];
    if (was) removed.fill(1, at, at + was.length);
    if (now && was) replaced.set(at, { end: at + was.length, text: now });
    else if (now) added.set(at, now);
    at += was.length;
    [gone, here] = [[], []];
  };
  let [goneLines, hereLines] = ["", ""];
  const flushLines = () => {
    for (const [op, pieces] of diffPieces(split(goneLines, WORDS), split(hereLines, WORDS), deadline)) {
      if (op === -1) gone = gone.concat(pieces);
      else if (op === 1) here = here.concat(pieces);
      else {
        flushWords();
        at += pieces.join("").length;
      }
    }
    flushWords();
    [goneLines, hereLines] = ["", ""];
  };
  for (const [op, pieces] of diffPieces(split(base, LINES), split(next, LINES), deadline)) {
    if (op === -1) goneLines += pieces.join("");
    else if (op === 1) hereLines += pieces.join("");
    else {
      flushLines();
      at += pieces.join("").length;
    }
  }
  flushLines();
  return { added, replaced, removed };
}

const samePrefix = (a: string, b: string) => {
  let n = 0;
  while (n < a.length && a[n] === b[n]) n += 1;
  return n;
};
const sameSuffix = (a: string, b: string, max: number) => {
  let n = 0;
  while (n < max && a[a.length - 1 - n] === b[b.length - 1 - n]) n += 1;
  return n;
};

const hasWord = (pieces: string[]) => pieces.some((piece) => !/^(<.*>|\s)$/.test(piece));
const closes = (text: string) => text.startsWith("</");

/** Two versions of the same words, a little different: the words once, and
 *  everything only one of them has. Null if they aren't alike. */
function joinAlike(mine: string[], theirs: string[]): string | null {
  const steps = diffPieces(theirs, mine, Date.now() + 200);
  const length = (pieces: string[]) => pieces.reduce((sum, piece) => sum + (hasWord([piece]) ? piece.length : 0), 0);
  const shared = steps.filter(([op]) => op === 0).flatMap(([, pieces]) => pieces);
  if (shared.filter((piece) => hasWord([piece])).length < 3) return null;
  if (length(shared) < 0.7 * Math.min(length(mine), length(theirs))) return null;
  let out = "";
  let [ours, others]: string[][] = [[], []];
  const flush = () => {
    const [x, y] = [ours.join(""), others.join("")];
    if (x.startsWith(y)) out += x;
    else if (y.startsWith(x)) out += y;
    else out += !hasWord(ours) && !hasWord(others) ? x : y + x;
    [ours, others] = [[], []];
  };
  for (const [op, pieces] of steps) {
    if (op === 1) ours = ours.concat(pieces);
    else if (op === -1) others = others.concat(pieces);
    else {
      flush();
      out += pieces.join("");
    }
  }
  flush();
  return out;
}

/** Two people put text at the very same spot, both in place of `was` (empty
 *  when nothing was there). Both are kept; what they have in common (the
 *  same words, saved by one and sent by the other) is there once. */
function joinAdded(was: string, mine: string, theirs: string): string {
  if (mine.startsWith(theirs)) return mine;
  if (theirs.startsWith(mine)) return theirs;
  const [a, z] = [split(mine, WORDS), split(theirs, WORDS)];
  const endsWith = (long: string[], short: string[]) =>
    hasWord(short) && short.length <= long.length && short.every((piece, n) => piece === long[long.length - short.length + n]);
  if (endsWith(a, z)) return mine;
  if (endsWith(z, a)) return theirs;
  if (was) {
    // The same tags, changed two ways.
    if (!hasWord(a) && !hasWord(z)) return mine;
    // Different parts of the same words.
    const [x, y] = [mine, theirs].map((text) => {
      const start = samePrefix(was, text);
      const end = sameSuffix(was, text, Math.min(was.length, text.length) - start);
      return { start, end: was.length - end, text: text.slice(start, text.length - end) };
    });
    const [first, second] = x.start <= y.start ? [x, y] : [y, x];
    if (first.end <= second.start) {
      return was.slice(0, first.start) + first.text + was.slice(first.end, second.start) + second.text + was.slice(second.end);
    }
  }
  const once = joinAlike(a, z);
  if (once !== null) return once;
  let same = 0;
  while (same < a.length && a[same] === z[same] && !a[same].startsWith("<")) same += 1;
  if (hasWord(a.slice(0, same))) return a.slice(0, same).join("") + z.slice(same).join("") + a.slice(same).join("");
  return closes(mine) ? mine + theirs : theirs + mine;
}

/**
 * Three-way merge: `mine` and `theirs` both started from `base`. Everything
 * either person added is kept, everything either removed goes. (Only when
 * both changed the same tag, such as making one line two kinds of heading,
 * does `mine` win: that holds no text.)
 */
export function merge3Text(base: string, mine: string, theirs: string): string {
  if (mine === theirs || theirs === base) return mine;
  if (mine === base) return theirs;
  const a = editsOf(base, mine);
  const z = editsOf(base, theirs);
  const both = (was: string, x?: string, y?: string) =>
    x !== undefined && y !== undefined ? joinAdded(was, x, y) : x ?? y ?? "";
  let out = "";
  for (let i = 0; i <= base.length; i++) {
    out += both("", a.added.get(i), z.added.get(i));
    const [x, y] = [a.replaced.get(i), z.replaced.get(i)];
    if (x || y) out += both(x && y && x.end === y.end ? base.slice(i, x.end) : "", x?.text, y?.text);
    if (i < base.length && !a.removed[i] && !z.removed[i]) out += base[i];
  }
  return out;
}

/** Maps a character offset in `before` to where it lands in `after`. */
export function makeOffsetMapper(before: string, after: string): (offset: number) => number {
  if (before === after) return (o) => o;
  const diffs = dmp.diff_main(before, after);
  return (offset) => dmp.diff_xIndex(diffs, Math.max(0, Math.min(offset, before.length)));
}

/**
 * Whether everything that changed from `origin` to `copy` is in `later`
 * too. Strict on purpose: added text must be there in one piece and in its
 * place. A wrong "no" can make words appear twice, a wrong "yes" loses them.
 */
export function containsTextChanges(origin: string, copy: string, later: string): boolean {
  if (copy === origin || copy === later) return true;
  const kept: { start: number; end: number; first: boolean; last: boolean }[] = [];
  const insertions: { at: number; text: string }[] = [];
  let at = 0;
  let laterAt = 0;
  for (const [op, text] of exactDiff(copy, later)) {
    if (op === 1) insertions.push({ at, text });
    if (op === 0) kept.push({ start: at, end: at + text.length, first: laterAt === 0, last: laterAt + text.length === later.length });
    if (op !== 1) at += text.length;
    if (op !== -1) laterAt += text.length;
  }
  at = 0;
  for (const [op, text] of exactDiff(origin, copy)) {
    if (op === 1) {
      const start = at;
      const end = at + text.length;
      const run = kept.find((k) => k.start <= start && end <= k.end);
      if (!run) return false;
      const before = start - run.start >= 8 || (run.start === 0 && run.first);
      const after = run.end - end >= 8 || (run.end === copy.length && run.last);
      if (text.length < 8 && !before && !after) return false;
    } else if (op === -1 && insertions.some((i) => Math.abs(i.at - at) <= text.length && i.text.includes(text))) {
      return false;
    }
    if (op !== -1) at += text.length;
  }
  return true;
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
export const sameJson: Same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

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

/** containsTextChanges for a canvas: per element. */
export function containsCanvasChanges(origin: CanvasElement[], copy: CanvasElement[], later: CanvasElement[]): boolean {
  const ops = diffCanvas(origin, copy, sameJson);
  if (!ops) return true;
  const byId = new Map(later.map((el) => [el.id, el]));
  return (
    ops.deletes.every((id) => !byId.has(id)) &&
    ops.upserts.every((el) => {
      const other = byId.get(el.id);
      return !!other && sameJson(other, el);
    })
  );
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
