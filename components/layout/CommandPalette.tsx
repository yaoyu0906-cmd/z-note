"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Dialog, Input } from "@/components/ui";
import { useUIStore } from "@/lib/store/useUIStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { useSettingsStore } from "@/lib/store/useSettingsStore";
import { useActiveEditorStore } from "@/lib/store/useActiveEditorStore";
import { SCRATCH_PAD_NOTE_ID } from "@/lib/scratchPad";
import { extractPlainText, readNoteContent } from "@/lib/ai/workspaceSearch";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { cloudGroupLabel, useCloudWorkspaceStore } from "@/lib/store/useCloudWorkspaceStore";
import { fetchAllCloudEntries, type CloudEntry } from "@/lib/sync";
import { findLocalLink } from "@/lib/cloudLocal";
import { buildCloudNoteId } from "@/lib/cloudNote";
import { buildCollabNoteId } from "@/lib/collab/ids";
import { createClient } from "@/lib/supabase/client";
import { QUICK_NOTES_FOLDER } from "@/lib/capture/names";
import type { Note } from "@/lib/types/note";

/** tag: where a hit lives when it isn't a file on this computer. */
type TextHit = { id: string; type: string; title: string; snippet: string; tag?: "Cloud" | "Shared" };

/** Words inside the person's own cloud files, searched in the database
 *  (supabase/cloud_search.sql) — nothing is downloaded. The excerpts are
 *  already plain text (no HTML/JSON). Files with a copy on this computer
 *  are left out: the local search above already covers them. If the
 *  add-on hasn't been run yet, this just finds nothing. */
async function searchCloudText(q: string): Promise<TextHit[]> {
  const { data, error } = await createClient().rpc("cloud_search", { q });
  if (error || !Array.isArray(data)) return [];
  const hits: TextHit[] = [];
  for (const row of data as { workspace_name: string; path: string; file_type: string; excerpt: string }[]) {
    if (findLocalLink(row.workspace_name, row.path)?.note) continue;
    const name = row.path.split("/").pop() ?? row.path;
    if (name.toLowerCase().includes(q)) continue; // already under "Cloud" (name match)
    hits.push({
      id: buildCloudNoteId(row.workspace_name, row.path),
      type: row.file_type === "canvas" ? "canvas" : "note",
      title: name.replace(/\.[^./]+$/, ""),
      snippet: row.excerpt,
      tag: "Cloud",
    });
  }
  return hits;
}

/** Words inside notes other people shared with you (directly or in a
 *  shared folder), searched in the database (supabase/cloud_search_shared.sql).
 *  If that add-on hasn't been run yet, this just finds nothing. */
async function searchSharedText(q: string): Promise<TextHit[]> {
  const { data, error } = await createClient().rpc("cloud_search_shared", { q });
  if (error || !Array.isArray(data)) return [];
  return (data as { file_id: string; path: string; file_type: string; excerpt: string }[]).map((row) => {
    const name = row.path.split("/").pop() ?? row.path;
    return {
      id: buildCollabNoteId(row.file_id),
      type: row.file_type === "canvas" ? "canvas" : "note",
      title: name.replace(/\.[^./]+$/, ""),
      snippet: row.excerpt,
      tag: "Shared" as const,
    };
  });
}

/** Notes saved by Quick Note: "Quick Notes/…" in a local folder. */
function isQuickNote(n: Note): boolean {
  return n.hasLocalHandle === true && n.path.startsWith(`${QUICK_NOTES_FOLDER}/`);
}

interface CommandCtx {
  router: ReturnType<typeof useRouter>;
  openQuickNote: () => void;
  openNewFile: () => void;
  openScratchPad: () => void;
  toggleSidebar: () => void;
  toggleTheme: () => void;
  toggleSplit: () => void;
  addWorkspace: () => void;
  save: () => void;
}

const COMMANDS: { id: string; label: string; run: (ctx: CommandCtx) => void }[] = [
  { id: "cmd-new-note", label: "New Note…", run: ({ openNewFile }) => openNewFile() },
  { id: "cmd-quick-note", label: "New Quick Note", run: ({ openQuickNote }) => openQuickNote() },
  { id: "cmd-scratch-pad", label: "Scratch Pad", run: ({ openScratchPad }) => openScratchPad() },
  { id: "cmd-save", label: "Save Note", run: ({ save }) => save() },
  { id: "cmd-open-folder", label: "Add Workspace Folder…", run: ({ addWorkspace }) => addWorkspace() },
  { id: "cmd-toggle-sidebar", label: "Toggle Sidebar", run: ({ toggleSidebar }) => toggleSidebar() },
  { id: "cmd-toggle-theme", label: "Toggle Light/Dark Theme", run: ({ toggleTheme }) => toggleTheme() },
  { id: "cmd-split-editor", label: "Toggle Split Editor", run: ({ toggleSplit }) => toggleSplit() },
  { id: "cmd-settings", label: "Open Settings", run: ({ router }) => router.push("/settings") },
  { id: "cmd-home", label: "Go to Home", run: ({ router }) => router.push("/") },
];

export function CommandPalette() {
  const open = useUIStore((s) => s.commandPaletteOpen);
  const setOpen = useUIStore((s) => s.setCommandPaletteOpen);
  const setQuickNoteOpen = useUIStore((s) => s.setQuickNoteOpen);
  const openNewFileDialog = useUIStore((s) => s.openNewFileDialog);
  const toggleSidebar = useUIStore((s) => s.toggleSidebar);
  const themeMode = useSettingsStore((s) => s.themeMode);
  const setThemeMode = useSettingsStore((s) => s.setThemeMode);
  const addWorkspace = useWorkspaceStore((s) => s.addWorkspace);
  const notes = useWorkspaceStore((s) => s.notes);
  const openTab = useTabsStore((s) => s.openTab);
  const toggleSplit = useTabsStore((s) => s.toggleSplit);
  const router = useRouter();
  const [query, setQuery] = useState("");
  const userId = useAuthStore((s) => s.user?.id);
  // Notes whose TEXT contains the query (title matches are listed above
  // them already). Plain case-insensitive substring, so any language
  // works. Runs after a short pause in typing, only while open.
  const [textHits, setTextHits] = useState<TextHit[]>([]);
  useEffect(() => {
    const q = query.trim().toLowerCase();
    if (!open || q.length < 2) {
      setTextHits([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const cloudSearch = userId ? searchCloudText(q).catch(() => []) : Promise.resolve([] as TextHit[]);
      const sharedSearch = userId ? searchSharedText(q).catch(() => []) : Promise.resolve([] as TextHit[]);
      const hits: TextHit[] = [];
      for (const note of notes) {
        if (cancelled || hits.length >= 8) break;
        if (note.title.toLowerCase().includes(q)) continue;
        const text = extractPlainText(await readNoteContent(note), note.type);
        const at = text.toLowerCase().indexOf(q);
        if (at === -1) continue;
        const start = Math.max(0, at - 30);
        const snippet = (start > 0 ? "…" : "") + text.slice(start, at + q.length + 50).trim();
        hits.push({ id: note.id, type: note.type, title: note.title, snippet });
      }
      const [cloudHits, sharedHits] = await Promise.all([cloudSearch, sharedSearch]);
      if (!cancelled) setTextHits([...hits, ...cloudHits, ...sharedHits]);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, notes, open, userId]);

  // Cloud files without a copy on this computer aren't in `notes`, so
  // their names are fetched (names only, no content) each time the
  // palette opens. Files that do have a local copy are already listed.
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const cloudNames = useCloudWorkspaceStore((s) => s.names);
  const [cloudEntries, setCloudEntries] = useState<(CloudEntry & { workspaceName: string })[]>([]);
  useEffect(() => {
    if (!open || !userId) return;
    let cancelled = false;
    fetchAllCloudEntries(userId)
      .then((rows) => {
        if (!cancelled) setCloudEntries(rows);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, userId]);
  const filteredCloud = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const out: { id: string; type: string; title: string; group: string }[] = [];
    for (const e of cloudEntries) {
      if (e.isFolder) continue;
      const name = e.path.split("/").pop() ?? e.path;
      if (!name.toLowerCase().includes(q)) continue;
      if (findLocalLink(e.workspaceName, e.path)?.note) continue;
      out.push({
        id: buildCloudNoteId(e.workspaceName, e.path),
        type: e.fileType === "canvas" || name.endsWith(".canvas") ? "canvas" : "note",
        title: name.replace(/\.[^./]+$/, ""),
        group: cloudGroupLabel(cloudNames, workspaces, e.workspaceName),
      });
      if (out.length >= 6) break;
    }
    return out;
  }, [cloudEntries, query, cloudNames, workspaces]);

  const filteredQuickNotes = useMemo(
    () =>
      notes
        .filter((n) => isQuickNote(n) && n.title.toLowerCase().includes(query.toLowerCase()))
        .slice(0, 6),
    [notes, query]
  );
  const filteredNotes = useMemo(
    () =>
      notes
        .filter((n) => !isQuickNote(n) && n.title.toLowerCase().includes(query.toLowerCase()))
        .slice(0, 6),
    [notes, query]
  );
  const filteredCommands = useMemo(
    () => COMMANDS.filter((c) => c.label.toLowerCase().includes(query.toLowerCase())),
    [query]
  );

  function close() {
    setOpen(false);
    setQuery("");
  }

  function openNote(noteId: string, type: string) {
    const note = notes.find((n) => n.id === noteId);
    if (note) openTab(note);
    router.push(`${type === "canvas" ? "/canvas" : "/note"}/${encodeURIComponent(noteId)}`);
    close();
  }

  function runCommand(cmd: (typeof COMMANDS)[number]) {
    cmd.run({
      router,
      openQuickNote: () => setQuickNoteOpen(true),
      openNewFile: () => openNewFileDialog(),
      openScratchPad: () => router.push(`/note/${SCRATCH_PAD_NOTE_ID}`),
      toggleSidebar,
      toggleTheme: () => setThemeMode(themeMode === "dark" ? "light" : "dark"),
      toggleSplit,
      addWorkspace,
      save: () => useActiveEditorStore.getState().triggerSave(),
    });
    close();
  }

  // Keyboard: every result in the order shown, one of them highlighted.
  // Up/Down move the highlight, Enter opens it; it starts on the first
  // result whenever the search changes.
  const actions: (() => void)[] = [
    ...filteredCommands.map((cmd) => () => runCommand(cmd)),
    ...filteredQuickNotes.map((n) => () => openNote(n.id, n.type)),
    ...filteredNotes.map((n) => () => openNote(n.id, n.type)),
    ...filteredCloud.map((h) => () => openNote(h.id, h.type)),
    ...textHits.map((h) => () => openNote(h.id, h.type)),
  ];
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [query, open]);
  const current = actions.length ? Math.min(active, actions.length - 1) : -1;
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [current]);

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return; // still typing with an input method (e.g. Chinese)
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!actions.length) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((current + step + actions.length) % actions.length);
    } else if (e.key === "Enter" && current >= 0) {
      e.preventDefault();
      actions[current]();
    }
  }

  // Each result's position in `actions` (counted as they're drawn), and
  // the highlight + hover handling that goes with it.
  let position = 0;
  function resultProps(run: () => void) {
    const i = position++;
    return {
      onClick: run,
      onMouseMove: () => i !== current && setActive(i),
      "data-active": i === current,
      className: `w-full text-left px-2 py-1.5 text-sm rounded text-ink dark:text-inkDark ${
        i === current ? "bg-accentSoft dark:bg-accentSoftDark" : ""
      }`,
    };
  }

  return (
    <Dialog open={open} onClose={close} placement="top">
      <div className="p-2">
        <Input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Search notes or type a command…"
        />
      </div>
      <div ref={listRef} className="max-h-80 overflow-y-auto zn-scroll py-1">
        {filteredCommands.length > 0 && (
          <div className="px-2 py-1">
            <p className="px-1 text-[11px] uppercase tracking-wide text-graphite dark:text-graphiteDark">Commands</p>
            {filteredCommands.map((cmd) => (
              <button key={cmd.id} {...resultProps(() => runCommand(cmd))}>
                {cmd.label}
              </button>
            ))}
          </div>
        )}
        {filteredQuickNotes.length > 0 && (
          <div className="px-2 py-1">
            <p className="px-1 text-[11px] uppercase tracking-wide text-graphite dark:text-graphiteDark">
              Quick Notes
            </p>
            {filteredQuickNotes.map((note) => (
              <button key={note.id} {...resultProps(() => openNote(note.id, note.type))}>
                {note.title}
              </button>
            ))}
          </div>
        )}
        {filteredNotes.length > 0 && (
          <div className="px-2 py-1">
            <p className="px-1 text-[11px] uppercase tracking-wide text-graphite dark:text-graphiteDark">Notes</p>
            {filteredNotes.map((note) => (
              <button key={note.id} {...resultProps(() => openNote(note.id, note.type))}>
                {note.title}
              </button>
            ))}
          </div>
        )}
        {filteredCloud.length > 0 && (
          <div className="px-2 py-1">
            <p className="px-1 text-[11px] uppercase tracking-wide text-graphite dark:text-graphiteDark">Cloud</p>
            {filteredCloud.map((hit) => (
              <button key={hit.id} {...resultProps(() => openNote(hit.id, hit.type))}>
                <span className="block">{hit.title}</span>
                <span className="block truncate text-xs text-graphite dark:text-graphiteDark">{hit.group}</span>
              </button>
            ))}
          </div>
        )}
        {textHits.length > 0 && (
          <div className="px-2 py-1">
            <p className="px-1 text-[11px] uppercase tracking-wide text-graphite dark:text-graphiteDark">In note text</p>
            {textHits.map((hit) => (
              <button key={hit.id} {...resultProps(() => openNote(hit.id, hit.type))}>
                <span className="block">
                  {hit.title}
                  {hit.tag && <span className="ml-2 text-[11px] text-graphite dark:text-graphiteDark">{hit.tag}</span>}
                </span>
                <span className="block truncate text-xs text-graphite dark:text-graphiteDark">{hit.snippet}</span>
              </button>
            ))}
          </div>
        )}
        {filteredCommands.length === 0 && filteredNotes.length === 0 && filteredQuickNotes.length === 0 && filteredCloud.length === 0 && textHits.length === 0 && (
          <p className="px-3 py-4 text-sm text-graphite dark:text-graphiteDark">No matches.</p>
        )}
      </div>
    </Dialog>
  );
}
