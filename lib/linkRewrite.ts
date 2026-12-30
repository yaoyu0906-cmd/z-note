"use client";

import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useDraftStore } from "@/lib/store/useDraftStore";
import { useActiveEditorStore } from "@/lib/store/useActiveEditorStore";
import { useSyncStore } from "@/lib/store/useSyncStore";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { fetchAllCloudEntries, fetchCloudFile } from "@/lib/sync";
import { findLocalLink } from "@/lib/cloudLocal";
import { buildCloudNoteId, pushCloudOnlyNote } from "@/lib/cloudNote";
import { readFile, writeFile } from "@/lib/fs/fileSystemAccess";
import { forgetCloudLinkCache, linkKey, NOTE_LINK_RE, pickTarget, type LinkTarget } from "@/lib/noteLinks";
import { SCRATCH_PAD_NOTE_ID } from "@/lib/scratchPad";
import type { Note, NoteType } from "@/lib/types/note";

/**
 * When notes are renamed or moved, [[links]] to them in other notes of the
 * same folder or cloud group are rewritten to the new name, so they keep
 * working. Only links that led to a moved note before are touched; a link
 * that now has to name the folder too (two notes with that name) gets the
 * "Folder/Name" form. Notes open in an editor get the new text through
 * their draft, so the editor shows it and nothing typed is lost.
 */

export interface PathMove {
  oldPath: string;
  newPath: string;
}

/** Notes whose text can hold links. */
const TEXT_TYPES = new Set(["md", "note", "txt"]);
/** Notes a link can lead to. */
const LINKABLE = new Set(["md", "note", "txt", "canvas"]);

const stripExt = (p: string) => p.replace(/\.[^./]+$/, "");
const titleOf = (p: string) => stripExt(p.split("/").pop() ?? p);

const HTML_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };
const decodeHtml = (s: string) => s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e: string) => HTML_ENTITIES[e]);
const encodeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** A note's place, before and after the moves (ids here are paths). */
interface Lists {
  before: LinkTarget[];
  after: LinkTarget[];
  moved: Map<string, string>;
}

function buildLists(items: { path: string; title?: string; type: string }[], moves: PathMove[]): Lists {
  const moved = new Map(moves.map((m) => [m.oldPath, m.newPath]));
  const back = new Map(moves.map((m) => [m.newPath, m.oldPath]));
  const after = items
    .filter((i) => LINKABLE.has(i.type))
    .map((i) => ({ id: i.path, path: i.path, title: i.title ?? titleOf(i.path), type: i.type }));
  const before = after.map((c) => {
    const old = back.get(c.path);
    return old ? { ...c, id: old, path: old, title: titleOf(old) } : c;
  });
  return { before, after, moved };
}

/** The text with links to moved notes renamed, or null if none changed. */
export function rewriteLinksInText(text: string, isHtml: boolean, fromNewPath: string, lists: Lists): string | null {
  if (!text.includes("[[")) return null;
  const back = new Map([...lists.moved].map(([o, n]) => [n, o]));
  const fromOldPath = back.get(fromNewPath) ?? fromNewPath;
  const before = lists.before.filter((c) => c.path !== fromOldPath);
  const after = lists.after.filter((c) => c.path !== fromNewPath);
  let changed = false;
  const next = text.replace(NOTE_LINK_RE, (whole, raw: string) => {
    const name = isHtml ? decodeHtml(raw) : raw;
    const target = pickTarget(name, { path: fromOldPath }, before);
    const newPath = target ? lists.moved.get(target.path) : undefined;
    if (!target || !newPath) return whole;
    const byPath = target.path.includes("/") && linkKey(name) === stripExt(target.path).toLowerCase();
    const leadsThere = (n: string) => pickTarget(n, { path: fromNewPath }, after)?.path === newPath;
    // Still works as written (say [[Plan.md]] after a move to another folder): keep it.
    if (leadsThere(name)) return whole;
    let newName = byPath ? stripExt(newPath) : titleOf(newPath);
    if (!leadsThere(newName)) newName = stripExt(newPath);
    if (!leadsThere(newName) || linkKey(newName) === linkKey(name)) return whole;
    changed = true;
    return `[[${isHtml ? encodeHtml(newName) : newName}]]`;
  });
  return changed ? next : null;
}

/** Rewrites one note: its draft if it's open (the editor takes it in),
 *  otherwise the saved file. */
async function rewriteNote(
  id: string,
  type: string,
  path: string,
  lists: Lists,
  read: () => Promise<string | null>,
  write: (text: string) => Promise<void>
) {
  const drafts = useDraftStore.getState();
  const open = drafts.hasDraft(id);
  const text = open ? drafts.getDraft(id)! : await read();
  if (!text) return;
  const next = rewriteLinksInText(text, type === "note", path, lists);
  if (next === null) return;
  if (!open) {
    await write(next);
    return;
  }
  const hadUnsavedEdits = drafts.isDirty(id);
  useDraftStore.getState().setDraft(id, next);
  // Unsaved edits of the person's own: the new links save along with them.
  if (hadUnsavedEdits) return;
  const save = useActiveEditorStore.getState().saveFns[id];
  if (save) {
    await save();
  } else {
    await write(next);
    useDraftStore.getState().markSaved(id, next);
  }
}

async function readLocal(note: Note): Promise<string | null> {
  const handle = useWorkspaceStore.getState().getFileHandle(note.id);
  if (handle) return readFile(handle).catch(() => null);
  return useWorkspaceStore.getState().noteContents[note.id] ?? null;
}

async function writeLocal(note: Note, text: string) {
  const handle = useWorkspaceStore.getState().getFileHandle(note.id);
  if (handle) await writeFile(handle, text);
  else await useWorkspaceStore.getState().setNoteContent(note.id, text);
  if (note.workspaceId) await useSyncStore.getState().pushIfSynced(note.workspaceId, note, text);
}

async function each(jobs: (() => Promise<void>)[]) {
  for (const job of jobs) {
    try {
      await job();
    } catch (err) {
      console.error("Couldn't update the links in a note.", err);
    }
  }
}

/** After notes moved inside one local folder. */
export async function rewriteLocalLinks(workspaceId: string, moves: PathMove[]): Promise<void> {
  if (moves.length === 0) return;
  const notes = useWorkspaceStore
    .getState()
    .notes.filter((n) => n.workspaceId === workspaceId && n.id !== SCRATCH_PAD_NOTE_ID);
  const lists = buildLists(notes, moves);
  await each(
    notes
      .filter((n) => TEXT_TYPES.has(n.type))
      .map((n) => () => rewriteNote(n.id, n.type, n.path, lists, () => readLocal(n), (t) => writeLocal(n, t)))
  );
}

/** After files moved inside one cloud group. For a folder, pass the
 *  folder's own paths with `isFolder`: every file in it is counted. */
export async function rewriteCloudLinks(
  workspaceName: string,
  oldPath: string,
  newPath: string,
  isFolder: boolean
): Promise<void> {
  const userId = useAuthStore.getState().user?.id;
  if (!userId || oldPath === newPath) return;
  forgetCloudLinkCache();
  const files = (await fetchAllCloudEntries(userId)).filter((e) => e.workspaceName === workspaceName && !e.isFolder);
  const moves: PathMove[] = isFolder
    ? files
        .filter((f) => f.path.startsWith(`${newPath}/`))
        .map((f) => ({ oldPath: oldPath + f.path.slice(newPath.length), newPath: f.path }))
    : [{ oldPath, newPath }];
  if (moves.length === 0) return;
  const lists = buildLists(
    files.map((f) => ({ path: f.path, type: f.fileType ?? "md" })),
    moves
  );
  await each(
    files
      .filter((f) => TEXT_TYPES.has(f.fileType ?? "md"))
      .map((f) => () => {
        const type = f.fileType ?? "md";
        // A file with a copy on this computer is changed there; its sync
        // carries the change up.
        const local = findLocalLink(workspaceName, f.path)?.note;
        if (local) return rewriteNote(local.id, type, f.path, lists, () => readLocal(local), (t) => writeLocal(local, t));
        const id = buildCloudNoteId(workspaceName, f.path);
        return rewriteNote(
          id,
          type,
          f.path,
          lists,
          async () => (await fetchCloudFile(userId, workspaceName, f.path))?.content ?? null,
          async (t) => {
            const result = await pushCloudOnlyNote(id, type as NoteType, t);
            if (!result.ok) throw new Error(result.reason);
          }
        );
      })
  );
}
