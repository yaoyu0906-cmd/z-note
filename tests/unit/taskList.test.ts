import { test } from "node:test";
import assert from "node:assert/strict";
import { marked } from "marked";
import { findTasks, toggleTask, taskListHtml } from "../../lib/editor/taskList";

const renderedBoxes = (md: string) =>
  ((marked.parse(md, { breaks: true }) as string).match(/type="checkbox"/g) ?? []).length;

const CORPUS = [
  "# To-do\n\n- [ ] ",
  "- [ ] a\n- [x] b\n  - [ ] nested\n* [X] star\n1. [ ] num\n> - [ ] quote",
  "```\n- [ ] code\n```\n- [ ]no space\n- [ ]\n-  [ ] two",
  "~~~md\n- [x] fenced\n~~~\ntext\n- [ ] after para",
  "- [ ]\ttab\n- [ ] \n- [ ] x\n2) [x] paren",
  "plain [ ] text\n[x] not a list\n- not a task",
];

test("findTasks finds exactly the boxes the preview draws", () => {
  for (const md of CORPUS) assert.equal(findTasks(md).length, renderedBoxes(md), md);
});

test("findTasks reports checked state in order", () => {
  assert.deepEqual(
    findTasks("- [ ] a\n- [x] b\n* [X] c").map((t) => t.checked),
    [false, true, true]
  );
});

test("toggleTask ticks and unticks only the chosen task", () => {
  const md = "# To-do\n\n- [ ] milk\n- [x] eggs\n";
  assert.equal(toggleTask(md, 0), "# To-do\n\n- [x] milk\n- [x] eggs\n");
  assert.equal(toggleTask(md, 1), "# To-do\n\n- [ ] milk\n- [ ] eggs\n");
});

test("toggleTask never touches a task inside a code block", () => {
  const md = "```\n- [ ] code\n```\n- [ ] real";
  assert.equal(toggleTask(md, 0), "```\n- [ ] code\n```\n- [x] real");
});

test("toggleTask returns null for an index that doesn't exist", () => {
  assert.equal(toggleTask("- [ ] a", 1), null);
  assert.equal(toggleTask("no tasks", 0), null);
});

test("toggleTask keeps Windows line endings", () => {
  assert.equal(toggleTask("- [ ] a\r\n- [ ] b\r\n", 1), "- [ ] a\r\n- [x] b\r\n");
});

const md = (src: string) => marked.parse(src, { breaks: true }) as string;

test("taskListHtml makes the boxes clickable in the editor, keeping checked state", () => {
  const out = taskListHtml(md("- [ ] a\n- [x] b"), true);
  assert.equal((out.match(/disabled/g) ?? []).length, 0);
  assert.equal((out.match(/data-zn-task=""/g) ?? []).length, 2);
  assert.equal((out.match(/checked=""/g) ?? []).length, 1);
  assert.ok(out.indexOf("checked") > out.indexOf(">a<"), "the checked box is the second one");
});

test("taskListHtml keeps boxes disabled when not clickable (read-only, PDF)", () => {
  const out = taskListHtml(md("- [x] b"), false);
  assert.ok(out.includes('disabled=""'));
  assert.ok(!out.includes("data-zn-task"));
  assert.ok(out.includes('class="zn-task-box"'));
});

test("taskListHtml wraps only the item's own text, not its sub-items", () => {
  const out = taskListHtml(md("- [x] two **bold** [l](x)\n  - [ ] nested\n"), true);
  assert.ok(out.includes('<span class="zn-task-text">two <strong>bold</strong> <a href="x">l</a></span><ul>'), out);
  assert.ok(out.includes('<span class="zn-task-text">nested</span></li>'), out);
});

test("taskListHtml handles loose lists (box inside a paragraph)", () => {
  const out = taskListHtml(md("- [ ] a\n\n- [x] b\n\n  more\n"), true);
  assert.ok(out.includes('<span class="zn-task-text">a</span></p>'), out);
  assert.ok(out.includes('<span class="zn-task-text">b</span></p>\n<p>more</p>'), out);
});

test("taskListHtml leaves other inputs and text alone", () => {
  assert.equal(taskListHtml('<p>type="checkbox"</p>', true), '<p>type="checkbox"</p>');
  assert.equal(taskListHtml('<input type="text" disabled="">', true), '<input type="text" disabled="">');
});

const nums = (out: string) => [...out.matchAll(/--zn-n: '([^']*)'/g)].map((m) => m[1]);

test("taskListHtml numbers a list 1, 2, 3 when no source is given", () => {
  const src = "1. a\n2. b\n3. c\n";
  assert.deepEqual(nums(taskListHtml(md(src), true)), ["1.", "2.", "3."]);
});

test("taskListHtml keeps a list's starting number", () => {
  const src = "3. c\n4. d\n";
  assert.deepEqual(nums(taskListHtml(md(src), true, src)), ["3.", "4."]);
  assert.deepEqual(nums(taskListHtml(md(src), true)), ["3.", "4."]);
});

test("taskListHtml shows the numbers as typed, skips included", () => {
  const src = "1. take out the trash\n2. skipping next\n4. skipped\n5. yeah bro\n7. uhhh\n";
  assert.deepEqual(nums(taskListHtml(md(src), true, src)), ["1.", "2.", "4.", "5.", "7."]);
});

test("taskListHtml numbers nested and quoted lists, leaves bullets alone", () => {
  const src = "- x\n  1. a\n  3. b\n\n5. p\n   - y\n   9. q\n\n> 2. r\n> 4. s\n\n```\n7. code\n```\n";
  const out = taskListHtml(md(src), true, src);
  assert.deepEqual(nums(out), ["1.", "3.", "5.", "9.", "2.", "4."]);
  assert.equal((out.match(/--zn-n:/g) ?? []).length, 6, "bullet items get no number");
});

test("taskListHtml tells each numbered list how many digits its biggest number has", () => {
  const src = "9998. a\n9999. b\n10000. c\n";
  const out = taskListHtml(md(src), true, src);
  assert.deepEqual(nums(out), ["9998.", "9999.", "10000."]);
  assert.ok(out.includes('<ol start="9998" class="zn-ol-wide" style="--zn-num-d: 5">'), out);
  assert.ok(!taskListHtml(md("10. a\n11. b\n"), true, "10. a\n11. b\n").includes("zn-ol-wide"), "up to 99 keeps the normal column");
  assert.ok(taskListHtml(md("1. a\n"), true, "1. a\n").includes('style="--zn-num-d: 1"'));
});

test("taskListHtml falls back to counting when the source doesn't match", () => {
  const out = taskListHtml(md("4. a\n5. b\n"), true, "something else entirely");
  assert.deepEqual(nums(out), ["4.", "5."]);
});
