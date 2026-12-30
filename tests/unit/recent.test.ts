import { test } from "node:test";
import assert from "node:assert/strict";
import { addRecent, renameRecent, visibleRecent, type RecentItem } from "@/lib/recent";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-27T12:00:00Z");
const item = (id: string, daysAgo = 0): RecentItem => ({ id, title: id, type: "md", openedAt: NOW - daysAgo * DAY });
const all = (r: RecentItem) => r;

test("shows the 3 last opened, newest first", () => {
  let list: RecentItem[] = [];
  ["a", "b", "c", "d"].forEach((id, i) => (list = addRecent(list, { id, title: id, type: "md" }, NOW + i)));
  assert.deepEqual(visibleRecent(list, all, NOW + 9).map((r) => r.id), ["d", "c", "b"]);
});

test("opening a file again moves it up, once", () => {
  const list = addRecent([item("a", 1), item("b", 2)], { id: "b", title: "b", type: "md" }, NOW);
  assert.deepEqual(list.map((r) => r.id), ["b", "a"]);
});

test("nothing older than a week", () => {
  const list = [item("today"), item("six", 6.9), item("week", 7), item("old", 30)];
  assert.deepEqual(visibleRecent(list, all, NOW).map((r) => r.id), ["today", "six"]);
});

test("files that are gone don't take up a place", () => {
  const list = [item("gone"), item("a"), item("gone2"), item("b"), item("c")];
  assert.deepEqual(visibleRecent(list, (r) => (r.id.startsWith("gone") ? null : r), NOW).map((r) => r.id), ["a", "b", "c"]);
});

test("a renamed file keeps its place under its new name", () => {
  assert.deepEqual(renameRecent([item("a"), item("b")], "b", "b2", "New").map((r) => [r.id, r.title]), [["a", "a"], ["b2", "New"]]);
});
