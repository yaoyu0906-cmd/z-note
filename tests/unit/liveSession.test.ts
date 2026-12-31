import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { CollabSession, type CollabTransport, type PeerInfo, type TransportStatus } from "@/lib/collab/session";
import { createCanvasStrategy, createTextStrategy } from "@/lib/collab/strategies";
import { applyCanvasOps } from "@/lib/collab/merge";
import { collabApi, type Permission } from "@/lib/collab/api";
import { useActiveEditorStore } from "@/lib/store/useActiveEditorStore";
import type { CanvasElement } from "@/lib/canvas/types";

/** The realtime channel, in memory: messages and presence arrive a moment
 *  later and in order, as over one connection. */
class Room {
  members = new Map<string, { on: Parameters<CollabTransport["open"]>[2]; info?: PeerInfo }>();
  sent: { from: string; t: string }[] = [];
  /** Messages that never arrive. */
  lose: (m: { from: string; t: string }) => boolean = () => false;
  delay = 4;
  private later(fn: () => void) { setTimeout(fn, this.delay); }
  private presence() {
    const state: Record<string, PeerInfo[]> = {};
    for (const [id, m] of this.members) if (m.info) state[id] = [m.info];
    for (const m of this.members.values()) m.on.onPresence(state);
  }
  drop(id: string, status: TransportStatus) {
    const m = this.members.get(id)!;
    this.members.delete(id);
    m.info = undefined;
    m.on.onStatus(status);
    this.presence();
    return () => { this.members.set(id, m); this.presence(); m.on.onStatus("SUBSCRIBED"); };
  }
  transport: CollabTransport = {
    open: async (_topic, id, on) => {
      this.later(() => { this.members.set(id, { on }); on.onStatus("SUBSCRIBED"); this.presence(); });
      return {
        send: (p) => {
          const message = structuredClone(p) as { from: string; t: string };
          this.sent.push(message);
          if (this.lose(message)) return;
          this.later(() => { for (const [other, m] of this.members) if (other !== id) m.on.onMessage(message); });
        },
        track: async (info) => {
          const copy = { ...info };
          this.later(() => { const m = this.members.get(id); if (m) { m.info = copy; this.presence(); } });
        },
        close: () => this.later(() => { this.members.delete(id); this.presence(); }),
      };
    },
  };
}

const wait = (ms = 260) => new Promise((r) => setTimeout(r, ms));
let room = new Room();
let cloud = { content: "", version: 1 };
let open: CollabSession[] = [];
// Each person has their own browser storage.
const stores: Record<string, Map<string, string>> = {};
let who = "A";
// A new file each time: what a session remembers must not leak between tests.
let file = "f0";
let files = 0;
function fresh(content: string) {
  file = `f${++files}`;
  room = new Room();
  cloud = { content, version: 1 };
  for (const k of Object.keys(stores)) delete stores[k];
}

/** One person's editor: the text stays when the session is reopened. */
class Person {
  text: string;
  session!: CollabSession;
  constructor(readonly name: string, readonly permission: Permission = "editor") { this.text = cloud.content; }
  async join(settle = true) {
    who = this.name;
    this.session = new CollabSession({
      transport: room.transport, fileId: file, noteId: `${this.name}-note`,
      self: { userId: this.name, name: this.name, avatarUrl: null, color: "#000" },
      permission: this.permission,
      strategy: createTextStrategy({ getText: () => this.text, setText: (t) => { this.text = t; } }),
      isDirty: () => this.text !== cloud.content, localBaseline: () => null,
    });
    open.push(this.session);
    if (settle) await wait();
  }
  type(text: string) { this.text += text; this.session.noteLocalChange(); }
  /** What a rename, a move or a tab switch does. */
  async reopen(typedMeanwhile = "") { this.session.stop(); this.text += typedMeanwhile; await wait(12); await this.join(); }
  save() { who = this.name; return this.session.persist(this.text); }
}
const count = (text: string, word: string) => text.split(word).length - 1;

before(() => {
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });
  Object.assign(globalThis, { window: { addEventListener() {}, removeEventListener() {} } });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (k: string) => stores[who]?.get(k) ?? null,
    setItem: (k: string, v: string) => { (stores[who] ??= new Map()).set(k, v); },
  } });
  collabApi.getFile = (async () => ({ id: "f", permission: permissionNow, ...cloud })) as unknown as typeof collabApi.getFile;
  collabApi.write = (async (_id: string, base: number, content: string) => {
    if (base !== cloud.version) return { ok: false, ...cloud };
    cloud = { content, version: cloud.version + 1 };
    return { ok: true, version: cloud.version };
  }) as unknown as typeof collabApi.write;
});
let permissionNow: Permission = "editor";
beforeEach(() => { fresh("start."); open = []; permissionNow = "editor"; });
afterEach(() => { open.forEach((s) => s.stop()); });

async function pair() {
  const a = new Person("A"), b = new Person("B");
  await a.join(); await b.join();
  return { a, b };
}

test("reopening before the text is saved doesn't send it twice", async () => {
  const { a, b } = await pair();
  a.type(" SW1"); await wait();
  assert.equal(b.text, "start. SW1");
  await a.reopen();
  assert.equal(b.text, "start. SW1");
  assert.equal(a.text, "start. SW1");
});

test("the last letters, typed just as it closes or while it reopens, arrive once", async () => {
  const { a, b } = await pair();
  a.type(" one"); await wait();
  a.type(" two"); await a.reopen(" three"); await wait();
  assert.equal(b.text, "start. one two three");
  assert.equal(a.text, b.text);
});

test("what the other person types meanwhile is kept, saved or not", async () => {
  for (const saved of [false, true]) {
    fresh("start.");
    const { a, b } = await pair();
    a.type(" SW1"); await wait();
    a.session.stop(); await wait(30);
    b.type(" from B"); await wait(120);
    if (saved) assert.equal(await b.save(), true);
    await a.join();
    for (const p of [a, b]) assert.equal(p.text, "start. SW1 from B", `${p.name}, saved: ${saved}`);
    a.session.stop(); b.session.stop(); await wait(20);
  }
});

test("reopening right after the other person saved without the last words keeps the words, once", async () => {
  const { a, b } = await pair();
  b.type(" bee"); await wait(130);
  cloud = { content: b.text, version: 2 }; // B's save, begun before A's words came
  a.type(" SW1"); await wait(130);
  await a.reopen();
  assert.equal(a.text, "start. bee SW1");
  assert.equal(b.text, "start. bee SW1");
});

test("nothing is lost when the other person is gone before anyone saved", async () => {
  const { a, b } = await pair();
  a.type(" SW1"); await wait();
  b.session.stop(); await wait(20);
  cloud = { content: "start. elsewhere", version: 5 };
  await a.reopen();
  assert.equal(count(a.text, "SW1"), 1);
  assert.equal(count(a.text, "elsewhere"), 1);
});

test("deleting text just before reopening doesn't bring it back or lose the other's text", async () => {
  cloud.content = "keep this. remove that. end.";
  const { a, b } = await pair();
  a.text = "keep this. end."; a.session.noteLocalChange(); await wait();
  a.session.stop(); await wait(20); b.type(" B"); await wait(120); await a.join();
  assert.equal(b.text, "keep this. end. B");
  assert.equal(a.text, "keep this. end. B");
});

test("someone who can only view also sees it once, and gets unsaved text when they open the file", async () => {
  const a = new Person("A"); await a.join();
  const v = new Person("V", "viewer"); permissionNow = "viewer"; await v.join();
  permissionNow = "editor";
  a.type(" SW1"); await wait();
  await a.reopen();
  assert.equal(v.text, "start. SW1");
  permissionNow = "viewer";
  const late = new Person("L", "viewer"); await late.join();
  assert.equal(late.text, "start. SW1");
});

test("a computer whose clock is behind still asks the person who was there first", async (t) => {
  const { a, b } = await pair();
  a.type(" SW1"); await wait();
  a.session.stop(); await wait(20); b.type(" B"); await wait(120);
  const now = Date.now;
  t.mock.method(Date, "now", () => now() - 600_000);
  await a.join();
  assert.equal(b.text, "start. SW1 B");
  assert.equal(a.text, "start. SW1 B");
});

test("text typed while the connection was down arrives once, both ways", async () => {
  const { a, b } = await pair();
  a.type(" SW1"); await wait();
  const back = room.drop(a.session.clientId, "CHANNEL_ERROR");
  a.type(" away"); b.type(" B"); await wait(130);
  back(); await wait(400);
  for (const p of [a, b]) for (const w of ["SW1", "away", " B"]) assert.equal(count(p.text, w), 1, `${p.name}: ${p.text}`);
  assert.equal(a.text, b.text);
});

test("text saved while the connection was down is still there after it comes back", async () => {
  for (const reopen of [false, true]) {
    fresh("start.");
    const { a, b } = await pair();
    a.type(" SW1"); await wait();
    const back = room.drop(a.session.clientId, "CHANNEL_ERROR");
    a.type(" away"); assert.equal(await a.save(), true);
    b.type(" B"); await wait(130);
    if (reopen) await a.reopen(); else back();
    await wait(400);
    for (const p of [a, b]) for (const w of ["SW1", "away", " B"]) assert.equal(count(p.text, w), 1, `${p.name}, reopen ${reopen}: ${p.text}`);
    a.session.stop(); b.session.stop(); await wait(20);
  }
});

test("someone new, who only has the stored text, gets the words that were never stored", async () => {
  const { a, b } = await pair();
  a.type(" SW1"); await wait();
  a.session.stop(); b.session.stop(); await wait(20);
  const c = new Person("C"); await c.join(); c.type(" C"); await wait();
  await a.join();
  for (const p of [a, c]) for (const w of ["SW1", " C"]) assert.equal(count(p.text, w), 1, `${p.name}: ${p.text}`);
});

test("both type while one is offline, and it is saved straight to the cloud before the live channel is back", async () => {
  for (const saver of ["A first", "B first"]) {
    fresh("top\n\nmiddle\n\nend");
    const { a, b } = await pair();
    a.type(" PRE"); await wait();
    const back = room.drop(a.session.clientId, "CHANNEL_ERROR");
    a.type(" OFF"); b.text = b.text.replace("top", "top one two"); b.session.noteLocalChange(); await wait(130);
    for (const p of saver === "A first" ? [a, b] : [b, a]) assert.equal(await p.save(), true);
    back(); a.type(" BACK"); await wait(500);
    await a.save(); await wait();
    for (const p of [a, b]) assert.equal(p.text, "top one two\n\nmiddle\n\nend PRE OFF BACK", `${p.name}, ${saver}`);
    a.session.stop(); b.session.stop(); await wait(20);
  }
});

test("a save still on its way when the connection comes back doesn't undo the other person's text", async () => {
  for (const sent of [false, true]) for (const early of [false, true]) for (const kind of ["rich", "markdown"]) {
    const rich = kind === "rich";
    fresh(rich ? "<p></p><p>first</p><p>slow</p>" : "\nfirst\nslow\n");
    const { a, b } = await pair();
    const put = (p: Person, line: string, text: string) => {
      const i = p.text.indexOf(rich ? "</p>" : "\n", line ? p.text.indexOf(line) : 0);
      p.text = p.text.slice(0, i) + text + p.text.slice(i); p.session.noteLocalChange();
    };
    put(a, "slow", " The meeting"); await wait(150);
    const back = room.drop(a.session.clientId, "CHANNEL_ERROR");
    put(a, "slow", " moved to ten");
    for (const letter of "Feed the cat") { put(b, "", letter); await wait(4); }
    assert.equal(await b.save(), true);
    // A's save reaches the cloud now, but its answers take a while. B's
    // next save may come before B hears about A's.
    const write = collabApi.write;
    let writes = 0;
    let other: Promise<boolean> | null = null;
    const more = () => (other ??= (put(b, "", "!"), b.save()));
    // Saves when the other person asks for it, as the app does.
    useActiveEditorStore.setState({ saveFns: { "B-note": async () => void (await b.save()) } } as never);
    collabApi.write = (async (...args: Parameters<typeof write>) => {
      const r = await write(...args);
      if (++writes === 2 && early) void more();
      await wait(200);
      return r;
    }) as typeof write;
    const saving = a.save(); if (sent) await wait(10); back(); await saving; if (early) await more();
    collabApi.write = write;
    await wait(); await b.save(); await wait(); await a.save(); await wait();
    const want = rich ? `<p>Feed the cat${early ? "!" : ""}</p><p>first</p><p>slow The meeting moved to ten</p>` : `Feed the cat${early ? "!" : ""}\nfirst\nslow The meeting moved to ten\n`;
    for (const [name, text] of [["A", a.text], ["B", b.text], ["cloud", cloud.content]]) assert.equal(text, want, `${kind}, ${name}, early: ${early}, sent: ${sent}`);
    useActiveEditorStore.setState({ saveFns: {} } as never);
    a.session.stop(); b.session.stop(); await wait(20);
  }
});

test("both lose the connection, and the one who missed the stored text comes back first", async () => {
  for (const typed of ["", " A was here"]) for (const newcomer of [false, true]) {
    fresh("<p>top</p><p>end</p>");
    const { a, b } = await pair();
    const backA = room.drop(a.session.clientId, "CHANNEL_ERROR");
    if (typed) { a.text = a.text.replace("end", "end" + typed); a.session.noteLocalChange(); }
    b.text = b.text.replace("top", "top Feed the cat"); b.session.noteLocalChange(); await wait(130);
    assert.equal(await b.save(), true);
    const backB = room.drop(b.session.clientId, "CHANNEL_ERROR");
    backA(); await wait(150);
    let third: Person | null = null;
    if (newcomer) { third = new Person("C"); await third.join(); }
    backB(); await wait(400);
    await a.save(); await wait(); await b.save(); await wait();
    const want = `<p>top Feed the cat</p><p>end${typed}</p>`;
    for (const p of [a, b, ...(third ? [third] : [])]) assert.equal(p.text, want, `${p.name}, typed: "${typed}", newcomer: ${newcomer}`);
    assert.equal(cloud.content, want);
    [a, b, third].forEach((p) => p?.session.stop()); await wait(20);
  }
});

test("hearing that someone saved text which never arrived doesn't let a save write over it", async () => {
  fresh("<p>top</p><p>end</p>");
  const { a, b } = await pair();
  room.drop(a.session.clientId, "CHANNEL_ERROR")(); await wait(); // B leads now
  room.lose = (m) => m.from === b.session.clientId && m.t === "op";
  b.text = b.text.replace("top", "top Feed the cat"); b.session.noteLocalChange(); await wait(130);
  assert.equal(await b.save(), true); await wait(20);
  room.drop(a.session.clientId, "CHANNEL_ERROR");
  a.text = a.text.replace("end", "end A"); a.session.noteLocalChange();
  assert.equal(await a.save(), true);
  assert.equal(cloud.content, "<p>top Feed the cat</p><p>end A</p>");
  assert.equal(a.text, cloud.content);
});

test("letters typed while the copies are compared again arrive once", async () => {
  fresh("<p>|start</p><p>two</p>");
  const { a, b } = await pair();
  room.delay = 150;
  const put = (text: string) => { b.text = b.text.replace("|", text + "|"); b.session.noteLocalChange(); };
  // Two saves of text that differs from B's: B asks for the full copy.
  for (const version of [2, 3]) room.members.get(b.session.clientId)!.on.onMessage({ t: "saved", version, hash: "other", from: a.session.clientId, uid: "A" });
  for (const letter of "sow5 sow6 sow7 ") { put(letter); await wait(45); }
  await wait(900);
  for (const p of [a, b]) assert.equal(p.text, "<p>sow5 sow6 sow7 |start</p><p>two</p>", p.name);
  assert.ok(room.sent.some((m) => m.t === "hello" && m.from === b.session.clientId));
});

test("reopening with the draft discarded doesn't delete it, or the other's text, for them", async () => {
  const { a, b } = await pair();
  a.type(" SW1"); b.type(" B"); await wait();
  const all = b.text;
  a.session.stop(); a.text = "start."; await wait(20); await a.join();
  assert.equal(b.text, all);
  assert.equal(a.text, all);
});

test("unsaved words similar to someone's stored change are not dropped", async () => {
  const { a, b } = await pair();
  a.type(" hello there"); await wait();
  b.session.stop(); await wait(20);
  cloud = { content: "start. hello world", version: 5 };
  await a.reopen();
  assert.equal(count(a.text, "there"), 1, a.text);
  assert.equal(count(a.text, "world"), 1, a.text);
});

test("if the other person never answers, text is still sent after a few seconds", async () => {
  const { a, b } = await pair();
  a.session.stop(); await wait(20);
  (b.session as unknown as { onMessage: () => void }).onMessage = () => {};
  a.text += " SW1"; await a.join();
  await wait(5500);
  assert.equal(room.sent.some((m) => m.t === "op"), true);
});

test("three quick reopenings with typing in between", async () => {
  const { a, b } = await pair();
  for (const w of [" a1", " a2", " a3"]) { a.type(w); await wait(100); await a.reopen(); b.type(w.replace("a", "b")); await wait(110); }
  for (const p of [a, b]) for (const w of ["a1", "a2", "a3", "b1", "b2", "b3"]) assert.equal(count(p.text, w), 1, `${p.name}: ${p.text}`);
  assert.equal(a.text, b.text);
});

test("canvas: reopening keeps the other person's unsaved move and delete", async () => {
  const el = (id: string, x: number) => ({ id, type: "rectangle", x, y: 0, width: 5, height: 5 }) as unknown as CanvasElement;
  const doc = (els: CanvasElement[]) => JSON.stringify({ version: 1, elements: els });
  cloud.content = doc([el("1", 0), el("2", 0)]);
  const person = (name: string) => {
    const p = { els: JSON.parse(cloud.content).elements as CanvasElement[], session: null as unknown as CollabSession, join: async () => {
      who = name;
      p.session = new CollabSession({
        transport: room.transport, fileId: file, noteId: name, self: { userId: name, name, avatarUrl: null, color: "" }, permission: "editor",
        strategy: createCanvasStrategy({ getElements: () => p.els, applyOps: (ops) => { p.els = applyCanvasOps(p.els, ops); }, replaceElements: (e) => { p.els = e; }, serialize: () => doc(p.els) }),
        isDirty: () => false, localBaseline: () => null,
      });
      open.push(p.session); await wait(400);
    } };
    return p;
  };
  const a = person("A"), b = person("B");
  await a.join(); await b.join();
  a.els = [...a.els, el("3", 3)]; a.session.noteLocalChange(); await wait(400);
  assert.equal(b.els.length, 3);
  a.session.stop(); await wait(20);
  b.els = b.els.filter((e) => e.id !== "3").map((e) => (e.id === "1" ? { ...e, x: 99 } : e)); b.session.noteLocalChange(); await wait(200);
  await a.join();
  for (const p of [a, b]) assert.deepEqual(p.els.map((e) => [e.id, e.x]), [["1", 99], ["2", 0]]);
});
