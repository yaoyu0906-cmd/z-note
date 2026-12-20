import { test } from "node:test";
import assert from "node:assert/strict";
import { claimLive, releaseLive, subscribeLive, setLiveSession, liveSession, subscribeLiveSessions } from "../../lib/collab/liveClaims";

test("first claim wins; others wait until release", () => {
  const a = Symbol("a"), b = Symbol("b");
  assert.equal(claimLive("f1", a), true);
  assert.equal(claimLive("f1", b), false);
  assert.equal(claimLive("f1", a), true);
  releaseLive("f1", b); // not the owner: no effect
  assert.equal(claimLive("f1", b), false);
  let calls = 0;
  const off = subscribeLive(() => calls++);
  releaseLive("f1", a);
  assert.equal(calls, 1);
  assert.equal(claimLive("f1", b), true);
  off();
  releaseLive("f1", b);
});

test("different files don't block each other", () => {
  const a = Symbol("a"), b = Symbol("b");
  assert.equal(claimLive("f2", a), true);
  assert.equal(claimLive("f3", b), true);
  releaseLive("f2", a);
  releaseLive("f3", b);
});

test("the holder's live session is visible to the other pane and cleared on release", () => {
  const a = Symbol("a"), b = Symbol("b");
  const sessionA = { name: "A" };
  let changes = 0;
  const off = subscribeLiveSessions(() => changes++);
  assert.equal(claimLive("f4", a), true);
  assert.equal(claimLive("f4", b), false);
  setLiveSession("f4", b, { name: "B" }); // not the holder: ignored
  assert.equal(liveSession("f4"), null);
  setLiveSession("f4", a, sessionA);
  assert.equal(liveSession("f4"), sessionA);
  assert.equal(changes, 1);
  releaseLive("f4", a);
  assert.equal(liveSession("f4"), null);
  assert.equal(changes, 2);
  off();
});
