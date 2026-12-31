import { test } from "node:test";
import assert from "node:assert/strict";
import { containsTextChanges as has, containsCanvasChanges } from "@/lib/collab/merge";
import type { CanvasElement } from "@/lib/canvas/types";

test("text: added words count when they are there in one piece and in place", () => {
  assert.equal(has("start.", "start. SW1", "start. SW1 more"), true);
  assert.equal(has("a\n\nstart.", "a\n\nstart. SW1", "a one two\n\nstart. SW1"), true);
  assert.equal(has("start.", "start.", "anything"), true);
  assert.equal(has("start.", "start. SW1", "start."), false);
  assert.equal(has("start.", "start. SW1", "start. elsewhere"), false);
  assert.equal(has("start.", "start. hello there", "start. hello world"), false);
});

test("text: the same letters scattered through someone's own text don't count", () => {
  assert.equal(has("start. end", "start. ok end", "start. opened the book end"), false);
  assert.equal(has("start.", "start. cat", "start. come and take it"), false);
});

test("text: removed text counts only while it stays away", () => {
  assert.equal(has("keep this. remove that. end.", "keep this. end.", "keep this. end. B"), true);
  assert.equal(has("keep this. remove that. end.", "keep this. end.", "keep this. remove that. end. B"), false);
});

test("canvas: every shape must be there as it was, and removed ones gone", () => {
  const el = (id: string, x = 0) => ({ id, x }) as unknown as CanvasElement;
  assert.equal(containsCanvasChanges([el("1")], [el("1"), el("2")], [el("1", 5), el("2")]), true);
  assert.equal(containsCanvasChanges([el("1")], [el("1"), el("2")], [el("1")]), false);
  assert.equal(containsCanvasChanges([el("1")], [], [el("1")]), false);
});
