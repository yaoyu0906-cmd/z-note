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
 *  - a numbered list that starts above 1 keeps that number (CSS counters);
 *  - with `clickable`, the renderer's `disabled` boxes (the browser
 *    swallows clicks on those) become boxes marked `data-zn-task`, whose
 *    clicks the editor turns into text edits. Read-only views and the PDF
 *    keep them disabled.
 * Runs on already-sanitized HTML and only adds markup it builds itself.
 */
export function taskListHtml(html: string, clickable: boolean): string {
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
  // List numbers are drawn by CSS counters (so they sit in the same column
  // as the boxes and bullet dots); a list that doesn't start at 1 carries
  // its starting number over to the counter.
  return (out + html.slice(pos)).replace(
    /<ol start="(\d+)">/g,
    (_m, n: string) => `<ol start="${n}" style="counter-reset: zn-ol ${Number(n) - 1}">`
  );
}
