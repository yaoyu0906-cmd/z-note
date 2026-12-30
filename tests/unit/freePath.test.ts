import { test } from "node:test";
import assert from "node:assert/strict";
import { freePath } from "@/lib/fileName";

test("a taken name gets (2), then (3)", () => {
  assert.equal(freePath("Untitled.md", []), "Untitled.md");
  assert.equal(freePath("Untitled.md", ["untitled.MD"]), "Untitled (2).md");
  assert.equal(freePath("Untitled.md", ["Untitled.md", "Untitled (2).md"]), "Untitled (3).md");
  assert.equal(freePath("Untitled.md", ["Untitled.canvas"]), "Untitled.md");
});

test("only the file's own name changes, not its folder", () => {
  assert.equal(freePath("v1.2/Notes", ["v1.2/Notes"]), "v1.2/Notes (2)");
  assert.equal(freePath("a/b.md", ["a/b.md", "b (2).md"]), "a/b (2).md");
  assert.equal(freePath(".env", [".env"]), ".env (2)");
});
