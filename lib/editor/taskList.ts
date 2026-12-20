import { marked, type Token, type Tokens } from "marked";
/**
 * Markdown task lists ("- [ ] milk", "- [x] eggs"), so a box ticked in the
 * preview can flip the matching "[ ]" / "[x]" in the text.
 *
 * Follows the same rules the preview's renderer (marked) uses to draw a
 * box: a list item ("-", "*", "+", "1." or "1)") whose text starts with
 * "[ ]", "[x]" or "[X]" followed by a space, outside fenced code blocks.
 * tests/unit/taskList.test.ts checks the counts against marked itself; the
 * editor also only toggles when its count matches the boxes on screen.
 */

export interface TaskMark {
  /** Offset in the text of the character between the brackets. */
  offset: number;
  checked: boolean;
}

const TASK_RE = /^([ \t]*(?:>[ \t]?)*[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+\[)([ xX])\] /;
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;

export function findTasks(content: string): TaskMark[] {
  const tasks: TaskMark[] = [];
  let fence: string | null = null;
  let lineStart = 0;
  for (const line of content.split("\n")) {
    const f = FENCE_RE.exec(line);
    if (fence) {
      // Closed by the same character, at least as long as the opener.
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
    } else if (f) {
      fence = f[1];
    } else {
      const m = TASK_RE.exec(line);
      if (m) tasks.push({ offset: lineStart + m[1].length, checked: m[2] !== " " });
    }
    lineStart += line.length + 1;
  }
  return tasks;
}

/** The text with task number `index` (0-based, in document order) ticked
 *  or unticked, or null if there's no such task. */
export function toggleTask(content: string, index: number): string | null {
  const task = findTasks(content)[index];
  if (!task) return null;
  return content.slice(0, task.offset) + (task.checked ? " " : "x") + content.slice(task.offset + 1);
}

const INPUT_RE = /<input\b[^>]*>/g;
// Where an item's own text ends: its sub-list, the next item, the end of
// its paragraph (loose lists) or any other block.
const BLOCK_EDGE_RE = /<\/?(?:ul|ol|li|p|div|blockquote|pre|table|h[1-6]|hr)\b/i;

/**
 * Prepares the rendered markdown's to-do boxes for display:
 *  - every box gets `class="zn-task-box"` (the look lives in globals.css);
 *  - the item's own text is wrapped in `<span class="zn-task-text">`, so a
 *    ticked item strikes through only its text, never its sub-items (a
 *    strikethrough on the whole item can't be undone by a child);
 *  - every numbered item carries its number (`--zn-n`), as typed in
 *    `source` when given (so "1. 2. 4." shows 4, not 3), and every
 *    numbered list how many digits its biggest number has (`--zn-num-d`),
 *    so CSS can draw numbers in the box column and widen it when needed;
 *  - with `clickable`, the renderer's `disabled` boxes (the browser
 *    swallows clicks on those) become boxes marked `data-zn-task`, whose
 *    clicks the editor turns into text edits. Read-only views and the PDF
 *    keep them disabled.
 * Runs on already-sanitized HTML and only adds markup it builds itself.
 */
export function taskListHtml(html: string, clickable: boolean, source?: string): string {
  let out = "";
  let pos = 0;
  INPUT_RE.lastIndex = 0;
  for (let m = INPUT_RE.exec(html); m; m = INPUT_RE.exec(html)) {
    const tag = m[0];
    if (!/\btype="checkbox"/.test(tag)) continue;
    const checked = /\bchecked\b/.test(tag) ? ' checked=""' : "";
    const box = clickable
      ? `<input type="checkbox" class="zn-task-box" data-zn-task=""${checked}>`
      : `<input type="checkbox" class="zn-task-box" disabled=""${checked}>`;
    const textStart = m.index + tag.length;
    const rest = html.slice(textStart);
    const edge = BLOCK_EDGE_RE.exec(rest);
    const textEnd = textStart + (edge ? edge.index : rest.length);
    const label = html.slice(textStart, textEnd).trim();
    out += html.slice(pos, m.index) + box + `<span class="zn-task-text">${label}</span>`;
    pos = textEnd;
    INPUT_RE.lastIndex = textEnd;
  }
  return numberLists(out + html.slice(pos), source);
}

/** Item numbers of every numbered list in `source`, in the order the lists
 *  open in the rendered HTML (a list before the lists nested inside it). */
function typedListNumbers(source: string): number[][] {
  const lists: number[][] = [];
  const walk = (tokens: Token[] | undefined) => {
    for (const t of tokens ?? []) {
      if (t.type === "list") {
        const list = t as Tokens.List;
        if (list.ordered) {
          lists.push(list.items.map((it) => Number(/^\s*(\d+)/.exec(it.raw)?.[1] ?? NaN)));
        }
        for (const it of list.items) walk(it.tokens);
      } else if ("tokens" in t && Array.isArray(t.tokens) && t.type !== "paragraph") {
        walk(t.tokens as Token[]);
      }
    }
  };
  try {
    walk(marked.lexer(source));
  } catch {
    return [];
  }
  return lists;
}

const LIST_TAG_RE = /<(\/?)(ol|ul|li)\b([^>]*)>/gi;

/** Adds `--zn-n` to numbered items and `--zn-num-d` to numbered lists. */
function numberLists(html: string, source?: string): string {
  // Pass 1: how many items each numbered list has, in opening order.
  const counts: number[] = [];
  const open: (number | null)[] = []; // index into counts for <ol>, null for <ul>
  for (const m of html.matchAll(LIST_TAG_RE)) {
    const [, close, tag] = m;
    const t = tag.toLowerCase();
    if (t === "li") {
      const top = open[open.length - 1];
      if (!close && top != null) counts[top]++;
    } else if (close) {
      open.pop();
    } else if (t === "ol") {
      counts.push(0);
      open.push(counts.length - 1);
    } else {
      open.push(null);
    }
  }
  if (counts.length === 0) return html;
  const fromSource = source ? typedListNumbers(source) : [];
  // Only trust the typed numbers when they describe the same lists.
  const typed = fromSource.length === counts.length ? fromSource : [];

  // Pass 2: write the numbers.
  type Frame = { kind: "ol"; at: number; attrs: string; nums: number[]; i: number; digits: number } | { kind: "ul" };
  const out: string[] = [];
  const stack: Frame[] = [];
  let olIndex = 0;
  let last = 0;
  for (const m of html.matchAll(LIST_TAG_RE)) {
    const [whole, close, tag, attrs] = m;
    out.push(html.slice(last, m.index));
    last = m.index! + whole.length;
    const t = tag.toLowerCase();
    if (t === "ol" && !close) {
      const k = olIndex++;
      const start = Number(/\bstart="(\d+)"/.exec(attrs)?.[1] ?? 1);
      const mine = typed[k];
      const nums =
        mine && mine.length === counts[k] && mine.every(Number.isFinite)
          ? mine
          : Array.from({ length: counts[k] }, (_, j) => start + j);
      stack.push({ kind: "ol", at: out.length, attrs, nums, i: 0, digits: 1 });
      out.push(""); // filled in at </ol>, once the widest number is known
    } else if (t === "ul" && !close) {
      stack.push({ kind: "ul" });
      out.push(whole);
    } else if (t === "li" && !close) {
      const top = stack[stack.length - 1];
      if (top?.kind === "ol") {
        const n = top.nums[top.i++] ?? top.i;
        top.digits = Math.max(top.digits, String(n).length);
        out.push(`<li${attrs} style="--zn-n: '${n}.'">`);
      } else {
        out.push(whole);
      }
    } else {
      if (t !== "li") {
        const frame = stack.pop();
        if (frame?.kind === "ol") out[frame.at] = `<ol${frame.attrs}${frame.digits >= 3 ? ' class="zn-ol-wide"' : ""} style="--zn-num-d: ${frame.digits}">`;
      }
      out.push(whole);
    }
  }
  out.push(html.slice(last));
  return out.join("");
}
