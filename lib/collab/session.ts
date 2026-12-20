import { createClient } from "@/lib/supabase/client";
import { collabApi, CollabError, type Permission } from "@/lib/collab/api";
import { hashContent } from "@/lib/collab/merge";
import { useActiveEditorStore } from "@/lib/store/useActiveEditorStore";

/**
 * One live editing session for one shared file.
 *
 * How it fits together
 *  - Everyone with the file open joins a PRIVATE realtime channel
 *    `collab:<file id>` (the database's realtime policies only let people
 *    with access in). Presence on that channel is the avatar list.
 *  - Local edits are sent as small changes (text patches / canvas element
 *    changes) a moment after typing, and merged into everyone else's
 *    editor — so independent edits in different places all survive.
 *  - Saving: exactly one editor at a time (the "leader": whoever has been
 *    in the session longest with edit rights) writes the shared copy to the
 *    database, using a compare-and-swap on the file's version. Everyone
 *    else's save asks the leader to save and waits for its "saved"
 *    confirmation, so there are never competing writers. If a write finds
 *    the stored copy changed underneath it, the two versions are merged
 *    (three-way) rather than one silently replacing the other; only a true
 *    same-spot conflict falls back to last-write-wins.
 *  - Nothing here ever discards what the person has typed: remote changes
 *    are merged INTO the current editor content, never substituted for it.
 */

export type CollabStatus = "connecting" | "live" | "solo" | "offline" | "revoked" | "error";

export interface PeerInfo {
  clientId: string;
  userId: string;
  name: string;
  avatarUrl: string | null;
  color: string;
  permission: Permission;
  joinedAt: number;
}

export interface RemoteCursor<T = unknown> {
  clientId: string;
  userId: string;
  data: T;
  at: number;
}

export interface SessionSnapshot {
  status: CollabStatus;
  permission: Permission | null;
  peers: PeerInfo[];
  isLeader: boolean;
  error: string | null;
}

/** Returned by takeLocalChange when the change can't be computed safely
 *  right now (a remote update hasn't reached the screen yet). */
export const RETRY = Symbol("retry");

export interface SyncStrategy {
  /** Sets the shared starting point to the stored copy's content. */
  init(serverContent: string): void;
  /** Content the editor holds right now, serialized for saving. */
  serialize(): string;
  /** What "the same content" means for comparisons (canvas ignores the
   *  per-person camera, for example). */
  key(content: string): string;
  /** Local changes since the last call, or null if there are none. */
  takeLocalChange(): unknown | null | typeof RETRY;
  /** Merges someone else's change into the editor. */
  applyRemoteChange(change: unknown): void;
  /** Merges a full copy from a peer into the editor, keeping local edits
   *  that haven't been sent yet. */
  adoptFull(content: string): void;
  /** Puts already-merged content into the editor (as a local change, so it
   *  is sent to everyone else on the next flush). */
  setLocalMerged(content: string): void;
  merge3(base: string, mine: string, theirs: string): string;
}

// ---------------------------------------------------------------------
// Transport: the realtime channel, behind a small interface. The default
// is a private Supabase Realtime channel; tests plug in an in-memory one.
// ---------------------------------------------------------------------
export type TransportStatus = "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED";

export interface TransportHandle {
  send(payload: unknown): void;
  track(state: PeerInfo): Promise<void>;
  close(): void;
}

export interface CollabTransport {
  open(
    topic: string,
    presenceKey: string,
    handlers: {
      onMessage: (payload: unknown) => void;
      onPresence: (state: Record<string, PeerInfo[]>) => void;
      onStatus: (status: TransportStatus) => void;
    }
  ): Promise<TransportHandle>;
}

export const supabaseTransport: CollabTransport = {
  async open(topic, presenceKey, handlers) {
    const supabase = createClient();
    try {
      // Private channels are authorised with the signed-in user's token.
      await supabase.realtime.setAuth();
    } catch {
      // The subscribe below reports the failure.
    }
    // A channel for this topic that's still closing (the other split pane
    // just handed the session over, or the note was reopened quickly)
    // would be handed back by channel(topic) and never join again: wait
    // for it to finish closing first. A joined or joining one belongs to a
    // live session and is left alone (only one editor holds a file's
    // session at a time, lib/collab/liveClaims.ts).
    const stale = supabase.getChannels().find((c) => c.topic === `realtime:${topic}`);
    if (stale && stale.state !== "joined" && stale.state !== "joining") await supabase.removeChannel(stale);
    const channel = supabase.channel(topic, {
      config: { private: true, broadcast: { self: false }, presence: { key: presenceKey } },
    });
    channel.on("broadcast", { event: "m" }, ({ payload }) => handlers.onMessage(payload));
    channel.on("presence", { event: "sync" }, () =>
      handlers.onPresence(channel.presenceState() as unknown as Record<string, PeerInfo[]>)
    );
    channel.subscribe((status) => handlers.onStatus(status as TransportStatus));
    return {
      send: (payload) => void channel.send({ type: "broadcast", event: "m", payload }),
      track: async (state) => {
        await channel.track(state);
      },
      close: () => void supabase.removeChannel(channel),
    };
  },
};

export interface SessionOptions {
  /** Defaults to a private Supabase Realtime channel. */
  transport?: CollabTransport;
  fileId: string;
  noteId: string;
  self: { userId: string; name: string; avatarUrl: string | null; color: string };
  permission: Permission;
  strategy: SyncStrategy;
  /** Whether the editor holds edits that aren't saved anywhere yet. */
  isDirty: () => boolean;
  /** The content this editor last loaded or saved locally, if any — the
   *  common ancestor for merging in edits made while away. */
  localBaseline: () => string | null;
}

const FLUSH_MS = 90;
const CURSOR_MS = 45;
const ACK_TIMEOUT_MS = 8000;
const ACCESS_POLL_MS = 20000;
const RECENT_LIMIT = 64;

type Message =
  | { t: "op"; change: unknown }
  | { t: "cursor"; data: unknown }
  | { t: "hello" }
  | { t: "state"; to: string; content: string }
  | { t: "saved"; version: number; hash: string }
  | { t: "save-req" };

type Envelope = Message & { from: string; uid: string };

// ---------------------------------------------------------------------
// Last stored copy per file, kept on this device. Lets reopening a note
// tell "I changed it while away" apart from "someone else changed it".
// ---------------------------------------------------------------------
const BASE_KEY = (fileId: string) => `znote-collab-base:${fileId}`;

function loadStoredBase(fileId: string): { version: number; content: string } | null {
  try {
    const raw = localStorage.getItem(BASE_KEY(fileId));
    return raw ? (JSON.parse(raw) as { version: number; content: string }) : null;
  } catch {
    return null;
  }
}

function saveStoredBase(fileId: string, version: number, content: string): void {
  try {
    localStorage.setItem(BASE_KEY(fileId), JSON.stringify({ version, content }));
  } catch {
    // Storage full or unavailable — reconciliation just falls back to the
    // in-editor baseline next time.
  }
}

export class CollabSession {
  readonly clientId: string = crypto.randomUUID();
  readonly fileId: string;
  readonly noteId: string;
  readonly ready: Promise<void>;

  private opts: SessionOptions;
  private strategy: SyncStrategy;
  private channel: TransportHandle | null = null;
  private queuedStatus: TransportStatus | null = null;
  private snapshot: SessionSnapshot;
  private stateListeners = new Set<() => void>();
  private cursorListeners = new Set<() => void>();
  private cursors = new Map<string, RemoteCursor>();
  private cursorList: RemoteCursor[] = [];
  private base: { version: number; content: string | null } = { version: 0, content: null };
  private recent: string[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private cursorTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingCursor: unknown = undefined;
  private lastCursor: unknown = undefined;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private waiters: { hash: string; resolve: (ok: boolean) => void }[] = [];
  private mismatches = 0;
  private greeted = false;
  private lastLeaderSeenAt = 0;
  private joinedAt = Date.now();
  private stopped = false;
  private live = false;

  constructor(opts: SessionOptions) {
    this.opts = opts;
    this.fileId = opts.fileId;
    this.noteId = opts.noteId;
    this.strategy = opts.strategy;
    this.snapshot = { status: "connecting", permission: opts.permission, peers: [], isLeader: false, error: null };
    this.ready = this.start();
  }

  // ------------------------------------------------------------------
  // React bindings
  // ------------------------------------------------------------------
  subscribe = (fn: () => void) => {
    this.stateListeners.add(fn);
    return () => this.stateListeners.delete(fn);
  };
  getSnapshot = () => this.snapshot;
  subscribeCursors = (fn: () => void) => {
    this.cursorListeners.add(fn);
    return () => this.cursorListeners.delete(fn);
  };
  getCursors = () => this.cursorList;

  get canEdit(): boolean {
    const p = this.snapshot.permission;
    return (p === "editor" || p === "owner") && this.snapshot.status !== "revoked";
  }

  private setSnapshot(patch: Partial<SessionSnapshot>) {
    const next = { ...this.snapshot, ...patch };
    next.isLeader = this.computeIsLeader(next);
    this.snapshot = next;
    this.stateListeners.forEach((fn) => fn());
  }

  private emitCursors() {
    this.cursorList = [...this.cursors.values()];
    this.cursorListeners.forEach((fn) => fn());
  }

  // ------------------------------------------------------------------
  // Lifecycle
  // ------------------------------------------------------------------
  private async start(): Promise<void> {
    try {
      const file = await collabApi.getFile(this.fileId);
      if (this.stopped) return;
      this.setSnapshot({ permission: file.permission });
      this.reconcileOnLoad(file.content, file.version);
      this.base = { version: file.version, content: file.content };
      saveStoredBase(this.fileId, file.version, file.content);
    } catch (err) {
      if (this.stopped) return;
      if (err instanceof CollabError && (err.code === "not_found" || err.code === "forbidden")) {
        this.setSnapshot({ status: "revoked", permission: null, error: err.message });
      } else {
        const offline = typeof navigator !== "undefined" && !navigator.onLine;
        this.setSnapshot({ status: offline ? "offline" : "error", error: err instanceof Error ? err.message : null });
      }
      return;
    }

    window.addEventListener("online", this.handleOnline);
    window.addEventListener("offline", this.handleOffline);
    this.pollTimer = setInterval(() => void this.checkAccess(), ACCESS_POLL_MS);
    await this.connect();
  }

  stop(): void {
    if (this.stopped) return;
    // Send any last keystrokes before leaving.
    this.flushNow();
    this.stopped = true;
    if (this.flushTimer) clearTimeout(this.flushTimer);
    if (this.cursorTimer) clearTimeout(this.cursorTimer);
    if (this.pollTimer) clearInterval(this.pollTimer);
    window.removeEventListener("online", this.handleOnline);
    window.removeEventListener("offline", this.handleOffline);
    this.waiters.forEach((w) => w.resolve(false));
    this.waiters = [];
    this.channel?.close();
    this.channel = null;
    this.stateListeners.clear();
    this.cursorListeners.clear();
  }

  /**
   * Brings the editor in line with the stored copy when the session starts,
   * without losing anything typed:
   *  - nothing differs → nothing to do;
   *  - only the stored copy changed since this device last saw it → show it;
   *  - only this device changed → keep it (it is sent out and saved next);
   *  - both changed → three-way merge.
   */
  private reconcileOnLoad(serverContent: string, serverVersion: number) {
    const s = this.strategy;
    s.init(serverContent);
    const local = s.serialize();
    if (s.key(local) === s.key(serverContent)) return;

    const stored = loadStoredBase(this.fileId);
    let next: string;
    if (stored && s.key(local) === s.key(stored.content)) next = serverContent;
    else if (stored && stored.version === serverVersion) next = local;
    else if (stored) next = s.merge3(stored.content, local, serverContent);
    else if (!this.opts.isDirty()) next = serverContent;
    else next = s.merge3(this.opts.localBaseline() ?? serverContent, local, serverContent);

    if (s.key(next) !== s.key(local)) s.setLocalMerged(next);
  }

  private async connect() {
    const transport = this.opts.transport ?? supabaseTransport;
    const handle = await transport.open(`collab:${this.fileId}`, this.clientId, {
      onMessage: (payload) => this.onMessage(payload as Envelope),
      onPresence: (state) => this.onPresence(state),
      onStatus: (status) => void this.onTransportStatus(status),
    });
    if (this.stopped) {
      handle.close();
      return;
    }
    this.channel = handle;
    if (this.queuedStatus) {
      const status = this.queuedStatus;
      this.queuedStatus = null;
      await this.onTransportStatus(status);
    }
  }

  private async onTransportStatus(status: TransportStatus) {
    if (this.stopped) return;
    if (!this.channel) {
      // Reported before open() handed back the channel — apply it once it has.
      this.queuedStatus = status;
      return;
    }
    if (status === "SUBSCRIBED") {
      this.live = true;
      await this.channel.track(this.presencePayload());
      this.setSnapshot({ status: "live", error: null });
      this.scheduleFlush();
    } else {
      this.live = false;
      this.greeted = false;
      const offline = typeof navigator !== "undefined" && !navigator.onLine;
      // "solo": the shared copy still loads and saves, there's just no
      // live presence/cursors right now (realtime keeps retrying).
      this.setSnapshot({ status: offline ? "offline" : "solo", peers: [] });
      this.cursors.clear();
      this.emitCursors();
    }
  }

  private handleOnline = () => {
    if (this.snapshot.status === "revoked") return;
    void this.checkAccess();
    // Save anything edited while offline.
    this.requestLocalSave();
  };

  private handleOffline = () => {
    if (this.snapshot.status === "revoked") return;
    this.live = false;
    this.setSnapshot({ status: "offline", peers: [] });
  };

  async checkAccess(): Promise<void> {
    if (this.stopped || this.snapshot.status === "revoked") return;
    try {
      const state = await collabApi.state(this.fileId);
      if (this.stopped) return;
      if (!state.permission) {
        // Also what happens when the owner deletes it — the server can't
        // tell those apart for us, so the message covers both.
        this.revoke("This item was deleted, or you no longer have access to it.");
      } else if (state.permission !== this.snapshot.permission) {
        this.setSnapshot({ permission: state.permission });
        if (this.live) void this.channel?.track(this.presencePayload());
      }
    } catch {
      // A failed check (offline, flaky network) changes nothing.
    }
  }

  private revoke(message: string) {
    this.live = false;
    this.channel?.close();
    this.channel = null;
    this.cursors.clear();
    this.emitCursors();
    this.setSnapshot({ status: "revoked", permission: null, peers: [], error: message });
  }

  // ------------------------------------------------------------------
  // Presence & leader
  // ------------------------------------------------------------------
  private presencePayload(): PeerInfo {
    return {
      clientId: this.clientId,
      userId: this.opts.self.userId,
      name: this.opts.self.name,
      avatarUrl: this.opts.self.avatarUrl,
      color: this.opts.self.color,
      permission: (this.snapshot.permission ?? "viewer") as Permission,
      joinedAt: this.joinedAt,
    };
  }

  setSelfColor(color: string) {
    this.opts.self.color = color;
    if (this.live) void this.channel?.track(this.presencePayload());
  }

  private onPresence(state: Record<string, PeerInfo[]>) {
    if (this.stopped) return;
    const peers: PeerInfo[] = [];
    for (const metas of Object.values(state)) {
      const latest = metas[metas.length - 1];
      if (latest?.clientId) peers.push(latest);
    }
    peers.sort((a, b) => a.joinedAt - b.joinedAt || a.clientId.localeCompare(b.clientId));

    const present = new Set(peers.map((p) => p.clientId));
    let cursorsChanged = false;
    for (const id of [...this.cursors.keys()]) {
      if (!present.has(id)) {
        this.cursors.delete(id);
        cursorsChanged = true;
      }
    }
    if (cursorsChanged) this.emitCursors();

    const hadOthers = this.snapshot.peers.some((p) => p.clientId !== this.clientId);
    this.setSnapshot({ peers });
    const others = peers.filter((p) => p.clientId !== this.clientId);

    if (others.length > 0 && !this.greeted) {
      // Just arrived: ask whoever is leading for their current copy, which
      // may include edits that haven't been saved yet.
      this.greeted = true;
      if (!this.snapshot.isLeader) this.send({ t: "hello" });
    }
    if (others.length > 0 && !hadOthers) {
      // Someone new can see us — show them where our cursor is.
      if (this.lastCursor !== undefined) this.send({ t: "cursor", data: this.lastCursor });
    }
    if (this.snapshot.isLeader && this.strategy.key(this.strategy.serialize()) !== this.strategy.key(this.base.content ?? "")) {
      this.requestLocalSave();
    }
  }

  private computeIsLeader(s: SessionSnapshot): boolean {
    const canEdit = s.permission === "editor" || s.permission === "owner";
    if (!canEdit || s.status === "revoked") return false;
    if (s.status !== "live") return true;
    const editors = s.peers.filter((p) => p.permission === "editor" || p.permission === "owner");
    if (editors.length === 0) return true;
    return editors[0].clientId === this.clientId;
  }

  private leaderPeer(): PeerInfo | null {
    const editors = this.snapshot.peers.filter((p) => p.permission === "editor" || p.permission === "owner");
    return editors[0] ?? null;
  }

  // ------------------------------------------------------------------
  // Messages
  // ------------------------------------------------------------------
  private send(message: Message) {
    // Viewers can't broadcast (the realtime policy rejects it) — they only
    // listen, and appear through presence.
    if (!this.live || !this.channel || !this.canEdit) return;
    this.channel.send({ ...message, from: this.clientId, uid: this.opts.self.userId });
  }

  private remember(content: string) {
    const h = hashContent(this.strategy.key(content));
    if (this.recent[this.recent.length - 1] === h) return;
    this.recent.push(h);
    if (this.recent.length > RECENT_LIMIT) this.recent.shift();
  }

  private onMessage(m: Envelope) {
    if (this.stopped || !m || m.from === this.clientId) return;
    const leader = this.leaderPeer();
    if (leader && m.from === leader.clientId) this.lastLeaderSeenAt = Date.now();

    switch (m.t) {
      case "op":
        this.strategy.applyRemoteChange(m.change);
        this.remember(this.strategy.serialize());
        break;
      case "cursor":
        this.cursors.set(m.from, { clientId: m.from, userId: m.uid, data: m.data, at: Date.now() });
        this.emitCursors();
        break;
      case "hello":
        if (this.snapshot.isLeader) {
          this.flushNow();
          this.send({ t: "state", to: m.from, content: this.strategy.serialize() });
        }
        break;
      case "state":
        if (m.to === this.clientId) {
          this.strategy.adoptFull(m.content);
          this.remember(this.strategy.serialize());
          this.mismatches = 0;
        }
        break;
      case "saved":
        this.onSaved(m.version, m.hash);
        break;
      case "save-req":
        if (this.snapshot.isLeader) this.requestLocalSave(true);
        break;
    }
  }

  private onSaved(version: number, hash: string) {
    const local = this.strategy.serialize();
    const localHash = hashContent(this.strategy.key(local));
    if (version > this.base.version) {
      this.base = { version, content: localHash === hash ? local : null };
      if (localHash === hash) saveStoredBase(this.fileId, version, local);
    }
    this.recent.push(hash);
    if (this.recent.length > RECENT_LIMIT) this.recent.shift();

    const still: typeof this.waiters = [];
    for (const w of this.waiters) {
      if (w.hash === hash || localHash === hash) w.resolve(true);
      else still.push(w);
    }
    this.waiters = still;

    // Drift check: if our copy still differs from what the leader saved
    // after two saves in a row (time for in-flight edits to settle), ask
    // for the leader's full copy and merge it in.
    const pending = this.strategy.takeLocalChange();
    if (pending === RETRY || pending) {
      if (pending && pending !== RETRY) this.send({ t: "op", change: pending });
      this.mismatches = 0;
    } else if (localHash !== hash) {
      this.mismatches += 1;
      if (this.mismatches >= 2) {
        this.mismatches = 0;
        this.send({ t: "hello" });
      }
    } else {
      this.mismatches = 0;
    }
  }

  // ------------------------------------------------------------------
  // Local edits & cursors
  // ------------------------------------------------------------------
  /** Call after every local edit. */
  noteLocalChange() {
    this.scheduleFlush();
  }

  private scheduleFlush(delay = FLUSH_MS) {
    if (this.stopped || !this.live) return;
    // A throttle, not a debounce: steady typing must not postpone sending
    // indefinitely (a large backlog of unsent edits makes merging harder).
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flushNow();
    }, delay);
  }

  private flushNow() {
    if (this.stopped || !this.live || !this.canEdit) return;
    const change = this.strategy.takeLocalChange();
    if (change === RETRY) {
      this.scheduleFlush(60);
      return;
    }
    if (!change) return;
    this.send({ t: "op", change });
    this.remember(this.strategy.serialize());
  }

  sendCursor(data: unknown) {
    this.lastCursor = data;
    this.pendingCursor = data;
    if (this.cursorTimer || !this.live) return;
    this.cursorTimer = setTimeout(() => {
      this.cursorTimer = null;
      if (this.pendingCursor !== undefined) this.send({ t: "cursor", data: this.pendingCursor });
      this.pendingCursor = undefined;
    }, CURSOR_MS);
  }

  /** Re-maps every remote cursor (e.g. after text shifted underneath them). */
  updateCursors(map: (data: unknown) => unknown) {
    if (this.cursors.size === 0) return;
    for (const [id, c] of this.cursors) this.cursors.set(id, { ...c, data: map(c.data) });
    this.emitCursors();
  }

  // ------------------------------------------------------------------
  // Saving
  // ------------------------------------------------------------------
  private requestLocalSave(explicit = false) {
    const fn = useActiveEditorStore.getState().saveFns[this.noteId];
    if (fn) void fn(explicit ? undefined : { background: true });
  }

  /**
   * Saves `snapshot` (the editor's content when this save started) to the
   * shared copy. Resolves true once that content — or newer content that
   * already includes it — is stored. Never changes the editor except to
   * merge in someone else's newer changes.
   */
  async persist(snapshot: string): Promise<boolean> {
    await this.ready;
    if (this.stopped) return false;
    const status = this.snapshot.status;
    if (status === "revoked" || status === "error") return false;
    if (!this.canEdit) return true;
    if (status === "offline") return false;

    const key = this.strategy.key(snapshot);
    if (this.base.content !== null && this.strategy.key(this.base.content) === key) {
      if (this.snapshot.isLeader) this.send({ t: "saved", version: this.base.version, hash: hashContent(key) });
      return true;
    }

    const leader = this.leaderPeer();
    if (this.live && !this.snapshot.isLeader && leader) {
      this.flushNow();
      const acked = await this.waitForSaved(hashContent(key));
      if (acked) return true;
      // The leader didn't confirm. If it's still around, try again next
      // time rather than writing over it; if it has gone quiet, save
      // directly so nothing is stranded.
      if (this.live && Date.now() - this.lastLeaderSeenAt < 15000) return false;
    }
    return this.writeCas(snapshot);
  }

  private waitForSaved(hash: string): Promise<boolean> {
    return new Promise((resolve) => {
      const waiter = { hash, resolve };
      this.waiters.push(waiter);
      this.send({ t: "save-req" });
      setTimeout(() => {
        const i = this.waiters.indexOf(waiter);
        if (i !== -1) {
          this.waiters.splice(i, 1);
          resolve(false);
        }
      }, ACK_TIMEOUT_MS);
    });
  }

  private async writeCas(snapshot: string): Promise<boolean> {
    const s = this.strategy;
    let content = snapshot;
    for (let attempt = 0; attempt < 4; attempt++) {
      let result;
      try {
        result = await collabApi.write(this.fileId, this.base.version, content);
      } catch (err) {
        if (err instanceof CollabError && (err.code === "not_found" || err.code === "forbidden")) {
          await this.checkAccess();
        }
        this.setSnapshot({ error: err instanceof Error ? err.message : "Couldn't save." });
        return false;
      }
      if (this.stopped) return false;

      if (result.ok) {
        this.base = { version: result.version, content };
        saveStoredBase(this.fileId, result.version, content);
        this.remember(content);
        if (this.snapshot.error) this.setSnapshot({ error: null });
        this.send({ t: "saved", version: result.version, hash: hashContent(s.key(content)) });
        return true;
      }

      // Someone else saved first. If their copy is one we've already
      // incorporated, ours simply supersedes it; otherwise merge.
      const server = result.content;
      const known = this.recent.includes(hashContent(s.key(server)));
      const merged = known || this.base.content === null ? content : s.merge3(this.base.content, content, server);
      this.base = { version: result.version, content: server };
      if (s.key(merged) !== s.key(content)) {
        // Fold their changes into the editor too, keeping anything typed
        // since this save began.
        const local = s.serialize();
        s.setLocalMerged(s.merge3(content, local, merged));
      }
      content = merged;
    }
    return false;
  }
}
