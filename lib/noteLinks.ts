"use client";

import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { fetchAllCloudEntries } from "@/lib/sync";
import { findLocalLink } from "@/lib/cloudLocal";
import { buildCloudNoteId, parseCloudNoteId } from "@/lib/cloudNote";
import { buildCollabNoteId, isCollabNoteId } from "@/lib/collab/ids";
import { collabApi } from "@/lib/collab/api";
import { readNoteContent } from "@/lib/ai/workspaceSearch";
import { createClient } from "@/lib/supabase/client";
import { SCRATCH_PAD_NOTE_ID } from "@/lib/scratchPad";
import type { Note } from "@/lib/types/note";

/**
 * Links between notes. A link is the plain text [[Note name]] in both
 * markdown and rich notes, so it survives syncing, sharing and other
 * devices, and finding "Linked from" is a text search.
 *
 * A link never gives access to anything: it only opens notes the person
 * can already reach from the note it's in: the same local folder, the
 * same cloud group, or (in a note shared with you) other notes shared with
 * you. A link to a note someone can't open says so instead.
 */

export interface LinkTarget {
  id: string;
  title: string;
  type: string;
  /** Path inside its folder or group, for telling same-named notes apart. */
  path: string;
}

/** Matches [[Name]] in text. Names can't contain "]", "[" or a line break. */
export const NOTE_LINK_RE = /\[\[([^\[\]\n]{1,120})\]\]/g;

function titleOf(path: string): string {
  return (path.split("/").pop() ?? path).replace(/\.[^./]+$/, "");
}

function dirOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? "" : path.slice(0, i);
}

const LINKABLE = new Set(["md", "note", "txt", "canvas"]);

let cloudCache: { at: number; userId: string; entries: Awaited<ReturnType<typeof fetchAllCloudEntries>> } | null = null;

/** Cloud files were renamed or moved: look them up afresh next time. */
export function forgetCloudLinkCache() {
  cloudCache = null;
}

async function cloudEntries(userId: string) {
  if (cloudCache && cloudCache.userId === userId && Date.now() - cloudCache.at < 10_000) return cloudCache.entries;
  const entries = await fetchAllCloudEntries(userId);
  cloudCache = { at: Date.now(), userId, entries };
  return entries;
}

/** Notes a link in `from` can point to (never `from` itself). */
export async function linkCandidates(from: Note): Promise<LinkTarget[]> {
  if (isCollabNoteId(from.id)) {
    // A note shared with you: only other notes shared with you.
    const out: LinkTarget[] = [];
    for (const item of useCollabStore.getState().sharedWithMe) {
      if (!item.is_folder) {
        out.push({ id: buildCollabNoteId(item.resource_id), title: titleOf(item.path), type: item.file_type ?? "md", path: item.path });
        continue;
      }
      try {
        for (const f of await collabApi.listFolder(item.resource_id)) {
          if (!f.is_folder) out.push({ id: buildCollabNoteId(f.id), title: titleOf(f.path), type: f.file_type ?? "md", path: f.path });
        }
      } catch {
        // That folder can't be listed right now: skip it.
      }
    }
    return out.filter((t) => t.id !== from.id);
  }

  const cloud = parseCloudNoteId(from.id);
  if (cloud) {
    const userId = useAuthStore.getState().user?.id;
    if (!userId) return [];
    const entries = await cloudEntries(userId);
    return entries
      .filter((e) => e.workspaceName === cloud.workspaceName && !e.isFolder && e.path !== cloud.path)
      .map((e) => ({
        // A cloud file with a copy on this computer opens as that copy.
        id: findLocalLink(e.workspaceName, e.path)?.note?.id ?? buildCloudNoteId(e.workspaceName, e.path),
        title: titleOf(e.path),
        type: e.fileType ?? "md",
        path: e.path,
      }));
  }

  if (!from.workspaceId) return [];
  return useWorkspaceStore
    .getState()
    .notes.filter((n) => n.workspaceId === from.workspaceId && n.id !== from.id && n.id !== SCRATCH_PAD_NOTE_ID && LINKABLE.has(n.type))
    .map((n) => ({ id: n.id, title: n.title, type: n.type, path: n.path }));
}

/** The note [[name]] points to, from `from`: the same name, case ignored;
 *  "Folder/Name" picks by path. With two of the same name, the one in the
 *  same folder wins. Null when there's none the person can open. */
export async function resolveNoteLink(name: string, from: Note): Promise<LinkTarget | null> {
  return pickTarget(name, from, await linkCandidates(from));
}

/** A note file ending someone may type in a link: [[Plan.md]] means [[Plan]]. */
const NOTE_EXT_RE = /\.(md|note|canvas|txt)$/i;

export function pickTarget(name: string, from: { path: string }, candidates: LinkTarget[]): LinkTarget | null {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return null;
  // The name as typed first, so a note really called "x.md" still wins.
  const found = pickExact(wanted, from, candidates);
  if (found) return found;
  const bare = wanted.replace(NOTE_EXT_RE, "").trim();
  return bare && bare !== wanted ? pickExact(bare, from, candidates) : null;
}

function pickExact(wanted: string, from: { path: string }, candidates: LinkTarget[]): LinkTarget | null {
  const byPath = candidates.filter((c) => c.path.replace(/\.[^./]+$/, "").toLowerCase() === wanted);
  if (byPath.length > 0) return byPath[0];
  const byName = candidates.filter((c) => c.title.toLowerCase() === wanted);
  if (byName.length === 0) return null;
  const here = dirOf(from.path);
  return byName.find((c) => dirOf(c.path) === here) ?? byName[0];
}

/** The link names in a note's text (as written, without duplicates). */
export function linkNamesIn(text: string): string[] {
  if (!text.includes("[[")) return [];
  return [...new Set([...text.matchAll(NOTE_LINK_RE)].map((m) => m[1]))];
}

/** Which of these link names don't lead to a note the person can open
 *  from `from` (lower-cased, trimmed). Shown as broken links, so a link
 *  to a renamed or deleted note doesn't look like it still works. */
export async function missingLinkNames(names: string[], from: Note): Promise<Set<string>> {
  if (names.length === 0) return new Set();
  const candidates = await linkCandidates(from);
  return new Set(names.filter((n) => !pickTarget(n, from, candidates)).map(linkKey));
}

/** How a link name is compared with missingLinkNames' result. */
export function linkKey(name: string): string {
  return name.trim().toLowerCase();
}

export function linkHref(target: LinkTarget): string {
  return `${target.type === "canvas" ? "/canvas" : "/note"}/${encodeURIComponent(target.id)}`;
}

/** What a link that can't be opened says. */
export function missingLinkMessage(name: string): string {
  return `No note called “${name}” that you can open from here. It may not exist, or you don't have access to it.`;
}

/** The Scratch Pad isn't in a folder or cloud group, so its links lead nowhere. */
export const SCRATCH_PAD_LINK_HINT = "Links work inside a folder or cloud group. Save this text as a note there to link it to other notes.";

/** The [[name]] around a text offset, if the offset is inside one. */
export function linkAt(text: string, offset: number): string | null {
  const lineStart = text.lastIndexOf("\n", offset - 1) + 1;
  const lineEnd = text.indexOf("\n", offset);
  const line = text.slice(lineStart, lineEnd === -1 ? undefined : lineEnd);
  const at = offset - lineStart;
  for (const m of line.matchAll(NOTE_LINK_RE)) {
    const start = m.index ?? 0;
    if (at >= start && at <= start + m[0].length) return m[1];
  }
  return null;
}

/** The "[[query" being typed right before the cursor, if any. */
export function typingLinkQuery(textBeforeCursor: string): string | null {
  const m = /\[\[([^\[\]\n]{0,60})$/.exec(textBeforeCursor);
  return m ? m[1] : null;
}

function mentions(content: string, title: string): boolean {
  const lower = content.toLowerCase();
  const name = title.toLowerCase();
  for (const m of lower.matchAll(NOTE_LINK_RE)) {
    const linked = m[1].trim();
    if (linked === name || linked.replace(NOTE_EXT_RE, "").trim() === name) return true;
  }
  return false;
}

/** Notes that link to `note`, from the places that note's own links can
 *  reach. Notes shared with you show none: who links to a shared note is
 *  the owner's business, and listing their other notes would show names
 *  you were never given. */
export async function findBacklinks(note: Note): Promise<LinkTarget[]> {
  if (isCollabNoteId(note.id) || note.id === SCRATCH_PAD_NOTE_ID) return [];
  const title = note.title;
  const cloud = parseCloudNoteId(note.id);
  if (cloud) {
    // Searched in the database (cloud_search.sql); nothing is downloaded.
    const { data, error } = await createClient().rpc("cloud_search", { q: `[[${title}]]` });
    if (error || !Array.isArray(data)) return [];
    return (data as { workspace_name: string; path: string; file_type: string }[])
      .filter((r) => r.workspace_name === cloud.workspaceName && r.path !== cloud.path)
      .map((r) => ({
        id: findLocalLink(r.workspace_name, r.path)?.note?.id ?? buildCloudNoteId(r.workspace_name, r.path),
        title: titleOf(r.path),
        type: r.file_type,
        path: r.path,
      }));
  }
  if (!note.workspaceId) return [];
  const out: LinkTarget[] = [];
  const notes = useWorkspaceStore
    .getState()
    .notes.filter((n) => n.workspaceId === note.workspaceId && n.id !== note.id && (n.type === "md" || n.type === "note" || n.type === "txt"));
  for (const n of notes) {
    const content = await readNoteContent(n);
    if (content.includes("[[") && mentions(content, title)) out.push({ id: n.id, title: n.title, type: n.type, path: n.path });
  }
  return out;
}

/**
 * Turns [[name]] in sanitized preview HTML into clickable links. Runs on
 * a detached DOM after DOMPurify, building the links with textContent and
 * dataset only, so nothing from the note can become markup. Text inside
 * code and pre is left alone.
 */
export function linkifyHtml(html: string, missing?: Set<string>, missingTitle: (name: string) => string = missingLinkMessage): string {
  if (typeof document === "undefined" || !html.includes("[[")) return html;
  const root = document.createElement("div");
  root.innerHTML = html;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text;
    if (t.data.includes("[[") && !t.parentElement?.closest("code, pre, a")) texts.push(t);
  }
  for (const t of texts) {
    const parts = t.data.split(/(\[\[[^\[\]\n]{1,120}\]\])/g);
    if (parts.length === 1) continue;
    const frag = document.createDocumentFragment();
    for (const part of parts) {
      const m = /^\[\[([^\[\]\n]{1,120})\]\]$/.exec(part);
      if (!m) {
        if (part) frag.appendChild(document.createTextNode(part));
        continue;
      }
      const a = document.createElement("a");
      a.href = "#";
      const isMissing = missing?.has(linkKey(m[1]));
      a.className = isMissing ? "zn-note-link zn-note-link-missing" : "zn-note-link";
      if (isMissing) a.title = missingTitle(m[1]);
      a.dataset.znNote = m[1];
      a.textContent = m[1];
      frag.appendChild(a);
    }
    t.replaceWith(frag);
  }
  return root.innerHTML;
}
