import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { diskRoot } from "./diskFs";
import { collabApi, type SharedByMeItem } from "@/lib/collab/api";
import { findShare, isMovePending, knownFileId, rememberFileId, useCollabStore } from "@/lib/store/useCollabStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { buildWorkspaceTree, collectFolderHandles } from "@/lib/fs/fileSystemAccess";
import { cloudMovesDone, queueCloudMove } from "@/lib/cloudMoves";
import { pushSharedCopy } from "@/lib/collab/pushShared";
import { saveStoredBase } from "@/lib/collab/session";
import { getSyncBase, moveSyncBases, setSyncBase } from "@/lib/syncBase";

const share = (path: string, is_folder = false, id = path): SharedByMeItem => ({
  resource_id: id, is_folder, path, workspace_name: "k", file_type: is_folder ? null : "md", updated_at: "", collaborator_count: 1,
});
const collab = () => useCollabStore.getState();
const paths = () => collab().sharedByMe.map((e) => e.path);
let disk: ReturnType<typeof diskRoot> | null = null;

/** localStorage whose items show up in Object.keys, as in a browser. */
function fakeStorage() {
  const s = {} as Record<string, unknown>;
  const hide = (name: string, value: unknown) => Object.defineProperty(s, name, { value, enumerable: false });
  hide("getItem", (k: string) => (Object.hasOwn(s, k) ? s[k] : null));
  hide("setItem", (k: string, v: string) => { s[k] = String(v); });
  hide("removeItem", (k: string) => { delete s[k]; });
  return s;
}
before(() => Object.defineProperty(globalThis, "localStorage", { value: fakeStorage(), configurable: true, writable: true }));
beforeEach(() => {
  (globalThis as { localStorage: unknown }).localStorage = fakeStorage();
  useCollabStore.setState({ sharedByMe: [] });
});
afterEach(() => { disk?.cleanup(); disk = null; });

test("the share list follows a rename at once, also inside a moved folder", () => {
  useCollabStore.setState({ sharedByMe: [share("a.md"), share("Class", true), share("Class/b.md"), share("Classic.md")] });
  rememberFileId("k", "Class/c.md", "c-id");
  const doneA = collab().itemMoved("k", "a.md", "k", "z.md", false);
  const doneB = collab().itemMoved("k", "Class", "k", "Old/Class", true);
  assert.deepEqual(paths(), ["z.md", "Old/Class", "Old/Class/b.md", "Classic.md"]);
  assert.equal(knownFileId("k", "Old/Class/c.md"), "c-id");
  assert.equal(knownFileId("k", "Class/c.md"), null);
  assert.equal(findShare(collab().sharedByMe, "k", "Old/Class/c.md")?.path, "Old/Class");
  assert.equal(isMovePending("k", "z.md"), true);
  assert.equal(isMovePending("k", "Old/Class/c.md"), true);
  doneA(); doneB();
  assert.equal(isMovePending("k", "z.md"), false);
});

test("a move of another cloud group's file changes nothing", () => {
  useCollabStore.setState({ sharedByMe: [share("a.md")] });
  collab().itemMoved("other", "a.md", "other", "z.md", false)();
  assert.deepEqual(paths(), ["a.md"]);
});

test("renaming and moving a file on this computer moves its share in the same step", async () => {
  disk = diskRoot({ "a.md": "one", "Sub/x.md": "" });
  const tree = await buildWorkspaceTree(disk.handle);
  useWorkspaceStore.setState({
    workspaces: [
      { id: "w", dirHandle: disk.handle, name: "w", folderTree: tree, folderHandles: collectFolderHandles(tree, disk.handle), expandedFolders: {}, favoriteFolders: [], cloudKey: "k" },
    ],
    notes: [], fileHandles: {},
  });
  await useWorkspaceStore.getState().refreshWorkspace("w");
  useCollabStore.setState({ sharedByMe: [share("a.md", false, "id-1")] });
  // Never a moment in which the renamed file looks as if it isn't shared.
  const gaps: string[] = [];
  const stop = useWorkspaceStore.subscribe((s) => {
    const note = s.notes.find((n) => n.path !== "Sub/x.md");
    queueMicrotask(() => {
      if (note && useWorkspaceStore.getState().notes.includes(note) && !findShare(collab().sharedByMe, "k", note.path)) gaps.push(note.path);
    });
  });
  await useWorkspaceStore.getState().renameNote("w::a.md", { path: "b.md", title: "b" });
  await useWorkspaceStore.getState().moveNote("w::b.md", "w", "Sub");
  assert.equal(findShare(collab().sharedByMe, "k", "Sub/b.md")?.resource_id, "id-1");
  await useWorkspaceStore.getState().moveFolder({ workspaceId: "w", path: "Sub" }, "w", "", "Sub 2");
  assert.deepEqual(paths(), ["Sub 2/b.md"]);
  stop();
  assert.deepEqual(gaps, []);
  await cloudMovesDone("w", "Sub 2/b.md");
});

test("cloud renames run in order, and a save on the same path waits", async () => {
  const log: string[] = [];
  let release = () => {};
  const at = (path: string) => [{ workspaceId: "w", path }];
  queueCloudMove(at("a"), () => new Promise<void>((r) => { release = () => { log.push("1"); r(); }; }));
  queueCloudMove(at("b"), async () => { log.push("2"); });
  await cloudMovesDone("w", "other"); // not touched: no waiting
  const save = cloudMovesDone("w", "b/x").then(() => log.push("save"));
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(log, []);
  release();
  await save;
  assert.deepEqual(log, ["1", "2", "save"]);
});

test("a failed cloud rename doesn't block later saves", async () => {
  const error = console.error;
  console.error = () => {};
  queueCloudMove([{ workspaceId: "w", path: "a" }], async () => { throw new Error("offline"); });
  await cloudMovesDone("w", "a");
  console.error = error;
});

test("a plain upload never writes over what someone else changed in a shared file", async (t) => {
  let stored = { content: "A1", version: 1 };
  t.mock.method(collabApi, "lookup", async () => ({ id: "f", is_folder: false, version: stored.version }));
  t.mock.method(collabApi, "getFile", async () => ({ id: "f", ...stored }));
  t.mock.method(collabApi, "write", async (_id: string, v: number, content: string) => {
    if (v !== stored.version) return { ok: false, ...stored };
    stored = { content, version: v + 1 };
    return { ok: true, version: stored.version };
  });
  saveStoredBase("f", 1, "A1");
  assert.equal(await pushSharedCopy("u", "k", "a.md", "A2"), true);
  assert.equal(stored.content, "A2");
  assert.equal(await pushSharedCopy("u", "k", "a.md", "A3"), true, "its own last upload counts as seen");
  stored = { content: "A3 and B's words", version: 9 };
  await assert.rejects(pushSharedCopy("u", "k", "a.md", "A4"), /Someone else/);
  assert.equal(stored.content, "A3 and B's words");
});

test("the last-synced fingerprints follow a rename, also inside a folder", () => {
  setSyncBase("u", "k", "Class/a.md", "x");
  setSyncBase("u", "k", "Classic.md", "y");
  const base = getSyncBase("u", "k", "Class/a.md");
  moveSyncBases("u", { cloudKey: "k", path: "Class" }, { cloudKey: "k", path: "New" }, true);
  assert.equal(getSyncBase("u", "k", "New/a.md"), base);
  assert.equal(getSyncBase("u", "k", "Class/a.md"), null);
  assert.notEqual(getSyncBase("u", "k", "Classic.md"), null);
});
