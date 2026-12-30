import { test } from "node:test";
import assert from "node:assert/strict";
import { placeLabel, resolvePlace, type PlaceContext } from "@/lib/newFilePlace";

const folder = (id: string, name: string, folders: string[] = []) => ({
  id,
  name,
  folderHandles: Object.fromEntries(["", ...folders].map((f) => [f, {}])),
});
const base: PlaceContext = {
  tab: "local",
  signedIn: true,
  workspaces: [folder("z", "Z-Note", ["School", "School/Bio"]), folder("w", "Work")],
  activeWorkspaceId: "z",
  localPlace: null,
  cloudPlace: null,
  cloudGroups: { "ws:z": ["", "School"], "ws:x": [""] },
};
const local = (workspaceId: string, folderPath: string) => ({ kind: "local", workspaceId, folderPath }) as const;

test("the folder last used", () => {
  assert.deepEqual(resolvePlace({ ...base, localPlace: { workspaceId: "z", folderPath: "School/Bio" } }), local("z", "School/Bio"));
});
test("nothing used yet: the main folder", () => {
  assert.deepEqual(resolvePlace(base), local("z", ""));
});
test("that folder was deleted: the closest one that still exists", () => {
  assert.deepEqual(resolvePlace({ ...base, localPlace: { workspaceId: "z", folderPath: "School/Bio/Lab/Old" } }), local("z", "School/Bio"));
  assert.deepEqual(resolvePlace({ ...base, localPlace: { workspaceId: "z", folderPath: "Gone" } }), local("z", ""));
});
test("its workspace was closed: the main folder", () => {
  assert.deepEqual(resolvePlace({ ...base, localPlace: { workspaceId: "closed", folderPath: "a" } }), local("z", ""));
  assert.deepEqual(resolvePlace({ ...base, activeWorkspaceId: "closed" }), local("z", ""));
});
test("no folder open: this browser", () => {
  assert.deepEqual(resolvePlace({ ...base, workspaces: [], localPlace: { workspaceId: "z", folderPath: "" } }), { kind: "browser" });
});
test("on the Cloud tab: a cloud folder, following the same folder when it's there", () => {
  assert.deepEqual(resolvePlace({ ...base, tab: "cloud", cloudPlace: { group: "ws:z", folderPath: "School" } }), { kind: "cloud", group: "ws:z", folderPath: "School" });
  assert.deepEqual(resolvePlace({ ...base, tab: "cloud", cloudPlace: { group: "gone", folderPath: "a" } }), { kind: "cloud", group: "ws:z", folderPath: "" });
  assert.deepEqual(resolvePlace({ ...base, tab: "cloud", cloudGroups: {} }), { kind: "cloud", group: null, folderPath: "" });
});
test("signed out: never the cloud", () => {
  assert.deepEqual(resolvePlace({ ...base, tab: "cloud", signedIn: false }), local("z", ""));
});
test("the Shared tab adds to this computer", () => {
  assert.deepEqual(resolvePlace({ ...base, tab: "shared" }), local("z", ""));
});
test("labels read like a path", () => {
  const names = { workspaces: base.workspaces, cloudLabels: { "ws:z": "Z-Note" } };
  assert.equal(placeLabel(local("z", "School/Bio"), names), "Z-Note / School / Bio");
  assert.equal(placeLabel({ kind: "cloud", group: "ws:z", folderPath: "" }, names), "Cloud / Z-Note");
  assert.equal(placeLabel({ kind: "cloud", group: null, folderPath: "" }, names), "Cloud / My Files");
  assert.equal(placeLabel({ kind: "browser" }, names), "this browser");
});
