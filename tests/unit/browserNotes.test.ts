import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { failPuts, installFakeIndexedDb } from "./fakeIdb";
import { diskRoot, failWriting } from "./diskFs";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useDraftStore } from "@/lib/store/useDraftStore";
import { buildWorkspaceTree, collectFolderHandles } from "@/lib/fs/fileSystemAccess";
import { saveBrowserNoteToFolder } from "@/lib/saveToFolder";

const idb = installFakeIndexedDb();
const store = () => useWorkspaceStore.getState();
let disk: ReturnType<typeof diskRoot> | null = null;
const text = (path: string) => new TextDecoder().decode(disk!.read(path)!);

/** Memory is gone, what's kept in the browser isn't. */
async function reload() {
  useWorkspaceStore.setState({ notes: [], noteContents: {}, fileHandles: {}, workspaces: [], activeWorkspaceId: null, restoring: true });
  useDraftStore.setState({ drafts: {}, savedContent: {} });
  await store().restoreWorkspaces();
}

async function openFolder(files: Record<string, string>) {
  disk = diskRoot(files);
  const tree = await buildWorkspaceTree(disk.handle);
  useWorkspaceStore.setState({
    workspaces: [
      { id: "w", dirHandle: disk.handle, name: "Notes", folderTree: tree, folderHandles: collectFolderHandles(tree, disk.handle), expandedFolders: {}, favoriteFolders: [], cloudKey: null },
    ],
    activeWorkspaceId: "w",
  });
}

beforeEach(async () => {
  idb.clear();
  await reload();
});
afterEach(() => {
  failPuts.on = false;
  failWriting.name = null;
  disk?.cleanup();
  disk = null;
});

test("a file made with no folder is still there, with its text, after a reload", async () => {
  const note = await store().createNote("Quick idea", "md");
  assert.equal(note.path, "Quick idea.md");
  await store().setNoteContent(note.id, "buy a kite");
  await reload();
  assert.equal(store().restoring, false);
  assert.deepEqual(store().notes.map((n) => [n.id, n.title, n.type]), [[note.id, "Quick idea", "md"]]);
  assert.equal(store().noteContents[note.id], "buy a kite");
});

test("one made but never typed in is kept too", async () => {
  await store().createNote("Sketch", "canvas");
  await reload();
  assert.deepEqual(store().notes.map((n) => n.path), ["Sketch.canvas"]);
});

test("a rename is kept, and the address stays the same", async () => {
  const note = await store().createNote("Old", "note");
  assert.equal(await store().renameNote(note.id, { path: "ideas/New name.note", title: "New name" }), note.id);
  await reload();
  assert.deepEqual(store().notes.map((n) => [n.id, n.title, n.path]), [[note.id, "New name", "New name.note"]]);
});

test("a deleted one doesn't come back", async () => {
  const note = await store().createNote("Bye", "txt");
  await store().deleteNote(note.id);
  await reload();
  assert.equal(store().notes.length, 0);
});

test("a save that didn't work says so instead of looking saved", async () => {
  const note = await store().createNote("Full", "md");
  failPuts.on = true;
  await assert.rejects(store().setNoteContent(note.id, "text"));
});

test("saving to a folder moves the newest text, never over a file with that name", async () => {
  const note = await store().createNote("Essay", "md");
  await store().setNoteContent(note.id, "older");
  useDraftStore.getState().setDraft(note.id, "newest");
  await openFolder({ "School/Essay.md": "someone else's" });
  const newId = await saveBrowserNoteToFolder(note.id, "w", "School");
  assert.equal(newId, "w::School/Essay (2).md");
  assert.equal(text("School/Essay (2).md"), "newest");
  assert.equal(text("School/Essay.md"), "someone else's");
  assert.equal(store().notes.some((n) => n.id === note.id), false);
  await reload();
  assert.equal(store().notes.length, 0, "the browser copy is gone once it's in the folder");
});

test("if the folder can't be written, the browser copy stays", async () => {
  const note = await store().createNote("Essay", "md");
  await store().setNoteContent(note.id, "text");
  await openFolder({ "a.md": "" });
  failWriting.name = "Essay.md";
  assert.equal(await saveBrowserNoteToFolder(note.id, "w", ""), null);
  assert.deepEqual(disk!.list(), ["a.md"]);
  await reload();
  assert.equal(store().noteContents[note.id], "text");
});
