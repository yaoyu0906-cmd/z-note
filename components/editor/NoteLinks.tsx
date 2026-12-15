"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, ChevronDown, Link2, X } from "lucide-react";
import {
  findBacklinks,
  linkCandidates,
  linkHref,
  missingLinkMessage,
  missingLinkNames,
  resolveNoteLink,
  SCRATCH_PAD_LINK_HINT,
  type LinkTarget,
} from "@/lib/noteLinks";
import { SCRATCH_PAD_NOTE_ID } from "@/lib/scratchPad";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useCollabStore } from "@/lib/store/useCollabStore";
import type { Note } from "@/lib/types/note";

/** The link names in this note (from `names`) that don't lead anywhere
 *  the person can open, rechecked shortly after the links change and
 *  whenever notes are added, renamed or removed. */
export function useMissingLinks(note: Note, names: string[]): Set<string> {
  const [missing, setMissing] = useState<Set<string>>(() => new Set());
  const namesKey = JSON.stringify([...names].sort());
  const notes = useWorkspaceStore((s) => s.notes);
  const shared = useCollabStore((s) => s.sharedWithMe);
  useEffect(() => {
    const list: string[] = JSON.parse(namesKey);
    if (list.length === 0) {
      setMissing((m) => (m.size ? new Set() : m));
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      missingLinkNames(list, note)
        .then((found) => {
          if (cancelled) return;
          setMissing((m) => (m.size === found.size && [...found].every((n) => m.has(n)) ? m : found));
        })
        .catch(() => {});
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // note.id, not note: the same note gets a new object on every save.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [namesKey, note.id, notes, shared]);
  return missing;
}

/** Opens the note a [[name]] link points to, or explains why it can't. */
export function useOpenNoteLink(note: Note) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 6000);
    return () => clearTimeout(t);
  }, [message]);
  const open = useCallback(
    async (name: string) => {
      if (note.id === SCRATCH_PAD_NOTE_ID) {
        setMessage(SCRATCH_PAD_LINK_HINT);
        return;
      }
      const target = await resolveNoteLink(name, note);
      if (!target) {
        setMessage(missingLinkMessage(name));
        return;
      }
      setMessage(null);
      router.push(linkHref(target));
    },
    [note, router]
  );
  return { openLink: open, linkMessage: message, clearLinkMessage: () => setMessage(null) };
}

/** One line under the editor header when a link couldn't be opened. */
export function LinkMessage({ message, onClose }: { message: string | null; onClose: () => void }) {
  if (!message) return null;
  return (
    <div className="flex items-center gap-1.5 px-3 py-1.5 text-xs border-b border-line dark:border-lineDark text-graphite dark:text-graphiteDark bg-paper dark:bg-paperDark">
      <Link2 size={13} className="shrink-0" />
      <span className="flex-1 min-w-0">{message}</span>
      <button onClick={onClose} aria-label="Dismiss" className="shrink-0 hover:text-ink dark:hover:text-inkDark">
        <X size={12} />
      </button>
    </div>
  );
}

/**
 * The list shown while typing "[[": notes this one can link to, filtered
 * by what's typed. The editor owns the keyboard: it calls `handleKey` on
 * every keydown and stops when it returns true.
 */
export function useLinkSuggest(note: Note, onPick: (target: LinkTarget) => void) {
  const [query, setQuery] = useState<string | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [candidates, setCandidates] = useState<LinkTarget[] | null>(null);
  const [active, setActive] = useState(0);
  const loadedFor = useRef<string | null>(null);

  useEffect(() => {
    if (query === null || loadedFor.current === note.id) return;
    loadedFor.current = note.id;
    linkCandidates(note)
      .then(setCandidates)
      .catch(() => setCandidates([]));
  }, [query, note]);

  const items = useMemo(() => {
    if (query === null || !candidates) return [];
    const q = query.trim().toLowerCase();
    return candidates
      .filter((c) => !q || c.title.toLowerCase().includes(q) || c.path.toLowerCase().includes(q))
      .sort((a, b) => Number(b.title.toLowerCase().startsWith(q)) - Number(a.title.toLowerCase().startsWith(q)) || a.title.localeCompare(b.title))
      .slice(0, 8);
  }, [query, candidates]);

  useEffect(() => setActive(0), [query]);

  const update = useCallback((q: string | null, at: DOMRect | null) => {
    setQuery(q);
    setRect(q === null ? null : at);
  }, []);

  const close = useCallback(() => update(null, null), [update]);

  function handleKey(e: { key: string; preventDefault: () => void }): boolean {
    if (query === null) return false;
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      return true;
    }
    if (items.length === 0) return false;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length);
      return true;
    }
    if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      onPick(items[Math.min(active, items.length - 1)]);
      close();
      return true;
    }
    return false;
  }

  const popup =
    query !== null && rect ? (
      <div
        style={{ top: rect.bottom + 4, left: rect.left }}
        className="fixed z-50 w-64 rounded-md border border-line dark:border-lineDark bg-white dark:bg-surfaceDark shadow-lg py-1"
        // Keep focus in the editor while clicking a suggestion.
        onMouseDown={(e) => e.preventDefault()}
      >
        <p className="px-3 pt-0.5 pb-1 text-[11px] uppercase tracking-wide text-graphite dark:text-graphiteDark">Link to a note</p>
        {note.id === SCRATCH_PAD_NOTE_ID && (
          <p className="px-3 py-1 text-xs text-graphite dark:text-graphiteDark">{SCRATCH_PAD_LINK_HINT}</p>
        )}
        {note.id !== SCRATCH_PAD_NOTE_ID && candidates === null && (
          <p className="px-3 py-1 text-xs text-graphite dark:text-graphiteDark">Loading…</p>
        )}
        {note.id !== SCRATCH_PAD_NOTE_ID && candidates !== null && items.length === 0 && (
          <p className="px-3 py-1 text-xs text-graphite dark:text-graphiteDark">No matching notes here.</p>
        )}
        {items.map((item, i) => (
          <button
            key={item.id}
            onMouseEnter={() => setActive(i)}
            onClick={() => {
              onPick(item);
              close();
            }}
            className={`w-full text-left px-3 py-1 text-sm truncate ${
              i === active ? "bg-accentSoft dark:bg-accentSoftDark text-ink dark:text-inkDark" : "text-ink dark:text-inkDark"
            }`}
          >
            {item.title}
            {item.path.includes("/") && (
              <span className="ml-2 text-[11px] text-graphite dark:text-graphiteDark">{item.path.slice(0, item.path.lastIndexOf("/"))}</span>
            )}
          </button>
        ))}
      </div>
    ) : null;

  return { linkQuery: query, updateLinkSuggest: update, closeLinkSuggest: close, handleLinkKey: handleKey, linkPopup: popup };
}

/** "Linked from": a collapsible list at the bottom of a note of the notes
 *  that link to it. Closed by default; only looks when opened. */
export function BacklinksFooter({ note }: { note: Note }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [links, setLinks] = useState<LinkTarget[] | null>(null);

  useEffect(() => {
    setLinks(null);
  }, [note.id, note.title]);

  useEffect(() => {
    if (!open || links !== null) return;
    let cancelled = false;
    findBacklinks(note)
      .then((found) => !cancelled && setLinks(found))
      .catch(() => !cancelled && setLinks([]));
    return () => {
      cancelled = true;
    };
  }, [open, links, note]);

  // The Scratch Pad isn't in a folder or cloud group: nothing can link to it.
  if (note.id === SCRATCH_PAD_NOTE_ID) return null;

  return (
    <div className="border-t border-line dark:border-lineDark bg-white dark:bg-surfaceDark">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-1 px-3 py-1.5 text-xs text-graphite dark:text-graphiteDark hover:text-ink dark:hover:text-inkDark"
      >
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        Linked from{links ? ` (${links.length})` : ""}
      </button>
      {open && (
        <div className="px-3 pb-2 max-h-32 overflow-y-auto zn-scroll">
          {links === null && <p className="text-xs text-graphite dark:text-graphiteDark">Looking…</p>}
          {links !== null && links.length === 0 && (
            <p className="text-xs text-graphite dark:text-graphiteDark">
              No notes link here yet. Type [[{note.title}]] in another note to link to this one.
            </p>
          )}
          {links?.map((l) => (
            <button
              key={l.id}
              onClick={() => router.push(linkHref(l))}
              className="block w-full text-left text-sm text-blue-600 dark:text-blue-400 hover:underline truncate"
            >
              {l.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
