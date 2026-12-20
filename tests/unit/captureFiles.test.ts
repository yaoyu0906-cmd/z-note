import { test } from "node:test";
import assert from "node:assert/strict";
import { ensureFile, writeUniqueFile } from "../../lib/capture/files";
import { writeFile } from "../../lib/fs/fileSystemAccess";
import { fakeRoot, readFake } from "./fakeFs";

test("ensureFile creates folders and writes content once", async () => {
  const root = fakeRoot();
  const r = await ensureFile(root, "Daily Notes/Daily Note - 2026-12-18.md", "# Daily Note - 2026-12-18\n\n");
  assert.equal(r.created, true);
  assert.equal(readFake(root, "Daily Notes/Daily Note - 2026-12-18.md"), "# Daily Note - 2026-12-18\n\n");
});

test("ensureFile keeps existing content", async () => {
  const root = fakeRoot();
  await ensureFile(root, "To-do.md", "# To-do\n\n- [ ] ");
  await writeFile((await ensureFile(root, "To-do.md", "")).handle, "# To-do\n\n- [x] done");
  const again = await ensureFile(root, "To-do.md", "# To-do\n\n- [ ] ");
  assert.equal(again.created, false);
  assert.equal(readFake(root, "To-do.md"), "# To-do\n\n- [x] done");
});

test("ensureFile recreates a deleted file", async () => {
  const root = fakeRoot(); // fresh root = the file was deleted
  assert.equal((await ensureFile(root, "To-do.md", "# To-do\n\n- [ ] ")).created, true);
});

test("writeUniqueFile keeps the old file", async () => {
  const root = fakeRoot();
  const a = await writeUniqueFile(root, "Quick Notes", "buy milk", "txt", "first");
  const b = await writeUniqueFile(root, "Quick Notes", "buy milk", "txt", "second");
  assert.equal(a.path, "Quick Notes/buy milk.txt");
  assert.equal(b.path, "Quick Notes/buy milk (2).txt");
  assert.equal(readFake(root, "Quick Notes/buy milk.txt"), "first");
});
