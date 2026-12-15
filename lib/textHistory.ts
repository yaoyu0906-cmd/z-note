import { makeOffsetMapper } from "@/lib/collab/merge";

/**
 * Undo/redo for a plain text box that other people (or the other split
 * pane) can also change. The browser's own undo is wiped whenever the
 * text is set from code, so it lost everything as soon as someone else
 * edited the note. This keeps each of this person's edits as "at offset
 * `at`, `removed` became `inserted`", and when the text changes under
 * them, moves those offsets along. Undo only ever reverses this person's
 * own edits; other people's text stays.
 */
interface Edit {
  at: number;
  removed: string;
  inserted: string;
  time: number;
}

/** Typing within this long of the last keystroke joins the same undo step. */
const GROUP_MS = 1000;
const MAX_STEPS = 500;

/** The single changed region between two texts (shared start and end kept). */
function diffEdit(prev: string, next: string): Omit<Edit, "time"> | null {
  if (prev === next) return null;
  let start = 0;
  const max = Math.min(prev.length, next.length);
  while (start < max && prev[start] === next[start]) start++;
  let endPrev = prev.length;
  let endNext = next.length;
  while (endPrev > start && endNext > start && prev[endPrev - 1] === next[endNext - 1]) {
    endPrev--;
    endNext--;
  }
  return { at: start, removed: prev.slice(start, endPrev), inserted: next.slice(start, endNext) };
}

export class TextHistory {
  private undoStack: Edit[] = [];
  private redoStack: Edit[] = [];

  /** This person changed `prev` into `next`. */
  record(prev: string, next: string) {
    const edit = diffEdit(prev, next);
    if (!edit) return;
    const now = Date.now();
    this.redoStack = [];
    const last = this.undoStack[this.undoStack.length - 1];
    if (last && now - last.time < GROUP_MS) {
      // Typing on: one more character right after the last ones.
      if (!last.removed && !edit.removed && edit.at === last.at + last.inserted.length && !edit.inserted.includes("\n")) {
        last.inserted += edit.inserted;
        last.time = now;
        return;
      }
      // Backspacing on: one more character right before the last ones.
      if (!last.inserted && !edit.inserted && edit.at + edit.removed.length === last.at) {
        last.at = edit.at;
        last.removed = edit.removed + last.removed;
        last.time = now;
        return;
      }
      // Delete key on: the next character at the same spot.
      if (!last.inserted && !edit.inserted && edit.at === last.at) {
        last.removed += edit.removed;
        last.time = now;
        return;
      }
    }
    this.undoStack.push({ ...edit, time: now });
    if (this.undoStack.length > MAX_STEPS) this.undoStack.shift();
  }

  /** Someone else changed the text: keep every step pointing at the same
   *  text. A step whose text they changed can't be undone any more. */
  mapThrough(prev: string, next: string) {
    if (prev === next || (!this.undoStack.length && !this.redoStack.length)) return;
    const map = makeOffsetMapper(prev, next);
    const move = (stack: Edit[], spanOf: (e: Edit) => string) =>
      stack.filter((e) => {
        const span = spanOf(e);
        const start = map(e.at);
        e.time = 0; // never join with typing that comes after
        if (!span) {
          e.at = start;
          return true;
        }
        // Kept if nothing inside the span changed. Older steps sit under
        // this person's later edits, so their text needn't be in `next` as
        // is; undo() checks the text before using a step anyway.
        const end = map(e.at + span.length - 1) + 1;
        if (end - start === span.length) {
          e.at = start;
          return true;
        }
        // A change next to the span can be read two ways (" L2 R2" losing
        // " L2" also reads as losing "L2 "): keep the step if its text is
        // still there, found from its start or from its last character.
        const fromEnd = end - span.length;
        for (const at of [start, fromEnd]) {
          if (at >= 0 && next.slice(at, at + span.length) === span) {
            e.at = at;
            return true;
          }
        }
        return false;
      });
    this.undoStack = move(this.undoStack, (e) => e.inserted);
    this.redoStack = move(this.redoStack, (e) => e.removed);
  }

  /** The text with this person's last edit reversed, and where the cursor goes. */
  undo(text: string): { text: string; caret: number } | null {
    while (this.undoStack.length) {
      const e = this.undoStack.pop()!;
      if (text.slice(e.at, e.at + e.inserted.length) !== e.inserted) continue;
      this.redoStack.push(e);
      return { text: text.slice(0, e.at) + e.removed + text.slice(e.at + e.inserted.length), caret: e.at + e.removed.length };
    }
    return null;
  }

  redo(text: string): { text: string; caret: number } | null {
    while (this.redoStack.length) {
      const e = this.redoStack.pop()!;
      if (text.slice(e.at, e.at + e.removed.length) !== e.removed) continue;
      e.time = 0;
      this.undoStack.push(e);
      return { text: text.slice(0, e.at) + e.inserted + text.slice(e.at + e.removed.length), caret: e.at + e.inserted.length };
    }
    return null;
  }

  /** The whole text was replaced (a fresh load): nothing to undo into. */
  clear() {
    this.undoStack = [];
    this.redoStack = [];
  }
}
