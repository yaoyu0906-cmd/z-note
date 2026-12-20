import { test } from "node:test";
import assert from "node:assert/strict";
import { createSharedSubscriptions } from "../../lib/sharedSubscription";

test("one channel per key, shared by every listener, closed after the last leaves", () => {
  let opened = 0;
  let closed = 0;
  const dispatchers = new Map<string, (v: string) => void>();
  const subs = createSharedSubscriptions<string>((key, dispatch) => {
    opened++;
    dispatchers.set(key, dispatch);
    return () => {
      closed++;
    };
  });
  const gotA: string[] = [];
  const gotB: string[] = [];
  const offA = subs.subscribe("n1", (v) => gotA.push(v));
  const offB = subs.subscribe("n1", (v) => gotB.push(v));
  assert.equal(opened, 1);
  dispatchers.get("n1")!("hello");
  assert.deepEqual(gotA, ["hello"]);
  assert.deepEqual(gotB, ["hello"]);
  offA();
  assert.equal(closed, 0);
  dispatchers.get("n1")!("again");
  assert.deepEqual(gotA, ["hello"]);
  assert.deepEqual(gotB, ["hello", "again"]);
  offB();
  assert.equal(closed, 1);
  offB(); // a second call does nothing
  assert.equal(closed, 1);
});

test("a key opened again after closing gets a fresh channel", () => {
  let opened = 0;
  const subs = createSharedSubscriptions<number>(() => {
    opened++;
    return () => undefined;
  });
  subs.subscribe("n2", () => undefined)();
  subs.subscribe("n2", () => undefined)();
  assert.equal(opened, 2);
});
