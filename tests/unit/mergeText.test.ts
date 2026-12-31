import { test } from "node:test";
import assert from "node:assert/strict";
import { merge3Text } from "@/lib/collab/merge";

const note = (top: string, end: string) =>
  `<p>${top}</p><p>first</p><p>slow The meeting moved to ${end}</p><ul><li><p>item</p></li></ul>`;

test("text one person typed stays when the other was away (QA's case)", () => {
  assert.equal(merge3Text(note("Feed ", "te"), note("Feed ", "ten and then on"), note("Feed the cat", "te")), note("Feed the cat", "ten and then on"));
  assert.equal(merge3Text(note("Feed", "te"), note("Feed ", "ten and then on"), note("Feed the cat", "te")), note("Feed the cat", "ten and then on"));
});

test("the same words in both copies are there once", () => {
  assert.equal(merge3Text("<p>a</p>", "<p>a one two</p>", "<p>a one two three</p>"), "<p>a one two three</p>");
  assert.equal(merge3Text("a\n", "a\nnew line\n", "a\nnew line\n"), "a\nnew line\n");
});

test("different words at the same spot are both kept, whole", () => {
  const out = merge3Text("<p>a</p>", "<p>a red</p>", "<p>a blue</p>");
  assert.ok(/ red\b/.test(out) && / blue\b/.test(out), out);
  assert.equal(merge3Text("the cat sat", "the cart sat", "the cats sat"), "the carts sat");
  // A word next to one the other person removed.
  assert.equal(merge3Text("<p>one w787x three</p>", "<p>one a787x w787x three</p>", "<p>one three</p>"), "<p>one a787x three</p>");
});

test("two copies of nearly the same words don't double them", () => {
  assert.equal(merge3Text("<p>|</p>", "<p>kid1 kid2 kid3 kid4 kid5 |</p>", "<p>kid1 kid22 kid3 kid4 kid5 |</p>"), "<p>kid1 kid22 kid3 kid4 kid5 |</p>");
  assert.equal(merge3Text("<p></p><p>a</p>", "<p>Remember the saddle and fe</p><p>a</p>", "<p>Remember the saddle and feather</p><p>a</p>"), "<p>Remember the saddle and feather</p><p>a</p>");
  // Different sentences that share a few words stay whole.
  const out = merge3Text("<p></p>", "<p>the cat sat on the mat</p>", "<p>the dog ran to the door</p>");
  assert.ok(out.includes("cat sat on the mat") && out.includes("dog ran to the door"), out);
});

test("formatting: nothing is cut in two", () => {
  assert.equal(merge3Text("<p>a</p><p>b</p>", "<h2>a</h2><p>b</p>", "<p>a</p><ul><li><p>b</p></li></ul>"), "<h2>a</h2><ul><li><p>b</p></li></ul>");
  assert.equal(merge3Text("<p>a b</p>", "<p><strong>a</strong> b</p>", "<p>a b c</p>"), "<p><strong>a</strong> b c</p>");
  assert.equal(merge3Text("<p>a</p>", "<h2>a</h2>", "<h3>a</h3>"), "<h2>a</h2>");
});

test("writing without spaces, and emoji", () => {
  assert.equal(merge3Text("今天开会", "今天下午开会", "今天开会讨论"), "今天下午开会讨论");
  assert.equal(merge3Text("ok 😀 go", "ok 😀 go now", "ok 😃 go"), "ok 😃 go now");
});

test("a large note with many changes merges exactly and quickly", () => {
  const lines = Array.from({ length: 6000 }, (_, i) => `<p>line ${i} with some words that repeat</p>`);
  const change = (tag: string, step: number) => lines.map((l, i) => (i % step ? l : l.replace("</p>", ` ${tag}${i}q</p>`))).join("");
  const [base, mine, theirs] = [lines.join(""), change("MINE", 7), change("THEIRS", 11)];
  const start = Date.now();
  const out = merge3Text(base, mine, theirs);
  assert.ok(Date.now() - start < 2000);
  assert.equal(out.length, mine.length + theirs.length - base.length);
});
