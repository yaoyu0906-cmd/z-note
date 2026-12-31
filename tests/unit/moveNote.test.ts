import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { diskRoot } from "./diskFs";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useDraftStore } from "@/lib/store/useDraftStore";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { writeFile } from "@/lib/fs/fileSystemAccess";
import { buildWorkspaceTree, collectFolderHandles } from "@/lib/fs/fileSystemAccess";

const store = () => useWorkspaceStore.getState();
const drafts = () => useDraftStore.getState();
let disk: ReturnType<typeof diskRoot>;
const text = (path: string) => new TextDecoder().decode(disk.read(path)!);

async function open(files: Record<string, string>) {
  disk = diskRoot(files);
  const tree = await buildWorkspaceTree(disk.handle);
  useWorkspaceStore.setState({
    workspaces: [
      { id: "w", dirHandle: disk.handle, name: "w", folderTree: tree, folderHandles: collectFolderHandles(tree, disk.handle), expandedFolders: {}, favoriteFolders: [], cloudKey: null },
    ],
    activeWorkspaceId: "w",
    notes: [],
    fileHandles: {},
  });
  useDraftStore.setState({ drafts: {}, savedContent: {} });
  useTabsStore.setState({ tabs: [], renamedIds: {} });
  await store().refreshWorkspace("w");
}
/** What an editor does when it opens a file, when you type, and when it saves. */
const load = (path: string) => {
  useTabsStore.getState().openTab(store().notes.find((n) => n.path === path)!);
  drafts().markSaved(`w::${path}`, text(path));
};
const save = async (id: string) => {
  const now = drafts().getDraft(id)!;
  await writeFile(store().getFileHandle(id)!, now);
  drafts().markSnapshotSaved(id, now);
};
afterEach(() => disk.cleanup());

test("text typed just before a move stays, still marked unsaved", async () => {
  await open({ "a.md": "one", "Sub/x.md": "" });
  load("a.md");
  drafts().setDraft("w::a.md", "one two");
  await store().moveNote("w::a.md", "w", "Sub");
  assert.equal(drafts().getDraft("w::Sub/a.md"), "one two");
  assert.equal(drafts().isDirty("w::Sub/a.md"), true);
  assert.equal(useTabsStore.getState().tabs[0].isDirty, true);
  assert.equal(drafts().hasDraft("w::a.md"), false);
});

test("moving a file away, editing it and moving it back shows the newest text", async () => {
  await open({ "a.md": "old", "Sub/x.md": "" });
  load("a.md");
  await store().moveNote("w::a.md", "w", "Sub");
  drafts().setDraft("w::Sub/a.md", "new");
  await save("w::Sub/a.md");
  await store().moveNote("w::Sub/a.md", "w", "");
  assert.equal(text("a.md"), "new");
  assert.equal(drafts().getDraft("w::a.md"), "new");
  assert.equal(drafts().isDirty("w::a.md"), false);
});

test("the same when its tab was closed before moving back", async () => {
  await open({ "a.md": "old", "Sub/x.md": "" });
  load("a.md");
  await store().moveNote("w::a.md", "w", "Sub");
  drafts().setDraft("w::Sub/a.md", "new");
  await save("w::Sub/a.md");
  useTabsStore.getState().closeTab("w::Sub/a.md");
  drafts().clear("w::Sub/a.md");
  await store().moveNote("w::Sub/a.md", "w", "");
  assert.equal(drafts().hasDraft("w::a.md"), false); // opens from the disk
});

test("renaming a folder and back shows the newest text, and keeps unsaved text", async () => {
  await open({ "Class/a.md": "old" });
  load("Class/a.md");
  await store().moveFolder({ workspaceId: "w", path: "Class" }, "w", "", "Class 2");
  assert.equal(drafts().hasDraft("w::Class/a.md"), false);
  drafts().setDraft("w::Class 2/a.md", "new");
  await save("w::Class 2/a.md");
  drafts().setDraft("w::Class 2/a.md", "new and more");
  await store().moveFolder({ workspaceId: "w", path: "Class 2" }, "w", "", "Class");
  assert.equal(text("Class/a.md"), "new");
  assert.equal(drafts().getDraft("w::Class/a.md"), "new and more");
  assert.equal(drafts().isDirty("w::Class/a.md"), true);
});

test("a new file under a moved file's old name starts empty", async () => {
  await open({ "a.md": "old", "Sub/x.md": "" });
  load("a.md");
  await store().moveNote("w::a.md", "w", "Sub");
  const note = await store().createNote("a", "md", "w", "");
  assert.equal(note.id, "w::a.md");
  assert.equal(drafts().hasDraft("w::a.md"), false);
});

test("a save that lands on the old file while it moves is done again on the new one", async () => {
  await open({ "a.md": "one", "Sub/x.md": "" });
  load("a.md");
  drafts().setDraft("w::a.md", "one two");
  const moving = store().moveNote("w::a.md", "w", "Sub");
  drafts().markSnapshotSaved("w::a.md", "one two"); // finished too late to be copied
  await moving;
  assert.equal(text("Sub/a.md"), "one");
  assert.equal(drafts().isDirty("w::Sub/a.md"), true);
});

test("text an editor hasn't handed over yet is taken along", async () => {
  await open({ "a.canvas": "1", "Sub/x.md": "" });
  load("a.canvas");
  const stop = drafts().registerFlush("w::a.canvas", () => drafts().setDraft("w::a.canvas", "2"));
  await store().moveNote("w::a.canvas", "w", "Sub");
  stop();
  assert.equal(drafts().getDraft("w::Sub/a.canvas"), "2");
});

test("a move says where the file ended up, or null", async () => {
  await open({ "a.md": "one", "Sub/a.md": "other" });
  assert.equal(await store().moveNote("w::a.md", "w", "Sub"), "Sub/a (2).md");
  assert.equal(await store().moveNote("w::Sub/a.md", "w", "Sub"), null);
});
