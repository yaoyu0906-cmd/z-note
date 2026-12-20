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

test("taskListHtml keeps a numbered list's starting number", () => {
  const out = taskListHtml(md("3. c\n4. d\n"), true);
  assert.ok(out.includes('<ol start="3" style="counter-reset: zn-ol 2">'), out);
  // A list that starts at 1 needs nothing extra.
  assert.ok(!taskListHtml(md("1. a\n2. b\n"), true).includes("counter-reset"));
});
