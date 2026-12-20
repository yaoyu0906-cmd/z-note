import { test } from "node:test";
import assert from "node:assert/strict";
import {
  localDateStamp,
  dailyNotePath,
  dailyNoteContent,
  TODO_PATH,
  TODO_CONTENT,
  quickNoteBaseName,
  templateHint,
  DAILY_HINT,
  TODO_HINT,
} from "../../lib/capture/names";

test("localDateStamp pads and uses local time", () => {
  assert.equal(localDateStamp(new Date(2026, 0, 5, 9, 0)), "2026-01-05");
  assert.equal(localDateStamp(new Date(2026, 11, 18, 23, 30)), "2026-12-18");
  assert.equal(localDateStamp(new Date(2026, 11, 19, 0, 5)), "2026-12-19");
});

test("dailyNotePath and content", () => {
  const d = new Date(2026, 11, 18, 14, 0);
  assert.equal(dailyNotePath(d), "Daily Notes/Daily Note - 2026-12-18.md");
  assert.equal(dailyNoteContent(d), "# Daily Note - 2026-12-18\n\n");
});

test("to-do constants", () => {
  assert.equal(TODO_PATH, "To-do.md");
  assert.equal(TODO_CONTENT, "# To-do\n\n- [ ] ");
});

test("quickNoteBaseName uses the first line, cleaned", () => {
  const now = new Date(2026, 11, 18, 14, 7);
  assert.equal(quickNoteBaseName("buy milk\nand eggs", now), "buy milk");
  assert.equal(quickNoteBaseName("  a/b?c<d>  ", now), "abcd");
  assert.equal(quickNoteBaseName("x".repeat(80), now).length, 60);
  assert.equal(quickNoteBaseName("ends with dot.", now), "ends with dot");
});

test("quickNoteBaseName example from the user", () => {
  assert.equal(
    quickNoteBaseName("remember to take the garbage out\nalso i think cheese is tasty", new Date()),
    "remember to take the garbage out",
  );
});

test("templateHint shows only on an untouched template", () => {
  assert.equal(templateHint("Daily Notes/Daily Note - 2026-12-18.md", "# Daily Note - 2026-12-18\n\n"), DAILY_HINT);
  assert.equal(templateHint("Daily Notes/Daily Note - 2026-12-18.md", "# Daily Note - 2026-12-18\n\nhi"), null);
  assert.equal(templateHint("To-do.md", "# To-do\n\n- [ ] "), TODO_HINT);
  assert.equal(templateHint("To-do.md", "# To-do\n\n- [ ] milk"), null);
  assert.equal(templateHint("notes/To-do.md", "# To-do\n\n- [ ] "), null);
});

test("quickNoteBaseName falls back when the first line can't be a name", () => {
  const now = new Date(2026, 11, 18, 14, 7);
  for (const bad of ["", "   ", "???", "con", "\nsecond line only"]) {
    assert.equal(quickNoteBaseName(bad, now), "Quick note 2026-12-18 14-07");
  }
});
