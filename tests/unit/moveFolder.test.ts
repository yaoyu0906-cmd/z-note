import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { diskRoot, failWriting } from "./diskFs";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { buildWorkspaceTree, collectFolderHandles, collectOtherFiles } from "@/lib/fs/fileSystemAccess";

// Bytes that aren't valid text: reading them as text and writing them back breaks them.
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0xff, 0xfe, 0x00, 0x80, 0xc3, 0x28]);
const FILES = {
  "Class/notes.md": "# Hi",
  "Class/slides.pdf": PDF,
  "Class/photo.PNG": PDF,
  "Class/week1/essay.docx": PDF,
  "Class/week1/todo.txt": "\ufeffbuy milk",
  "Other/readme.md": "x",
};

let disk: ReturnType<typeof diskRoot>;
async function open(files: Record<string, Uint8Array | string>) {
  disk = diskRoot(files);
  const tree = await buildWorkspaceTree(disk.handle);
  useWorkspaceStore.setState({
    workspaces: [
      { id: "w", dirHandle: disk.handle, name: "w", folderTree: tree, folderHandles: collectFolderHandles(tree, disk.handle), expandedFolders: {}, favoriteFolders: [], cloudKey: null },
    ],
    notes: [],
    fileHandles: {},
  });
}
afterEach(() => {
  failWriting.name = null;
  disk.cleanup();
});

test("renaming a folder keeps every file in it, byte for byte", async () => {
  await open(FILES);
  const before = disk.read("Class/week1/todo.txt");
  const path = await useWorkspaceStore.getState().moveFolder({ workspaceId: "w", path: "Class" }, "w", "", "Class 2027");
  assert.equal(path, "Class 2027");
  assert.deepEqual(disk.list(), [
    "Class 2027/notes.md", "Class 2027/photo.PNG", "Class 2027/slides.pdf", "Class 2027/week1/essay.docx", "Class 2027/week1/todo.txt", "Other/readme.md",
  ]);
  assert.deepEqual(disk.read("Class 2027/slides.pdf"), PDF);
  assert.deepEqual(disk.read("Class 2027/week1/essay.docx"), PDF);
  assert.deepEqual(disk.read("Class 2027/week1/todo.txt"), before);
});

test("moving a folder into another keeps every file in it", async () => {
  await open(FILES);
  await useWorkspaceStore.getState().moveFolder({ workspaceId: "w", path: "Class" }, "w", "Other");
  assert.deepEqual(disk.list(), [
    "Other/Class/notes.md", "Other/Class/photo.PNG", "Other/Class/slides.pdf", "Other/Class/week1/essay.docx", "Other/Class/week1/todo.txt", "Other/readme.md",
  ]);
  assert.deepEqual(disk.read("Other/Class/slides.pdf"), PDF);
});

test("if one file can't be copied, the folder stays as it was and no half copy is left", async () => {
  await open(FILES);
  const before = disk.list();
  failWriting.name = "essay.docx";
  const error = console.error;
  console.error = () => {};
  const path = await useWorkspaceStore.getState().moveFolder({ workspaceId: "w", path: "Class" }, "w", "", "New");
  console.error = error;
  assert.equal(path, null);
  assert.deepEqual(disk.list(), before);
  assert.deepEqual(disk.read("Class/slides.pdf"), PDF);
});

test("the tree lists files Z-Note can't open, apart from its own and system ones", async () => {
  await open({ ...FILES, ".z-note-meta.json": "{}", "Class/.DS_Store": "x", ".z-note-trash/a/item/old.pdf": PDF, "zip.zip": PDF });
  const tree = useWorkspaceStore.getState().workspaces[0].folderTree!;
  assert.deepEqual(collectOtherFiles(tree), ["Class/photo.PNG", "Class/slides.pdf", "Class/week1/essay.docx", "zip.zip"]);
});
