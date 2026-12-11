/**
 * "Ask my notes" (CLAUDE.md §7, §14-B) needs some way to find relevant
 * notes without sending the whole workspace to the API on every question.
 * Z-Note has no backend and no embeddings pipeline, so this is a plain
 * client-side keyword search over note text — fast, free, and works
 * offline, matching the app's Fast/Simple/Private philosophy. It's
 * intentionally simple (term-frequency scoring with a title boost), not a
 * ranking system in its own right.
 *
 * Only ever runs when the user explicitly turns on "search my notes" for
 * a question (see components/ai/AIPanel.tsx) — never automatically.
 */

import type { Note } from "@/lib/types/note";
import { readFile } from "@/lib/fs/fileSystemAccess";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useDraftStore } from "@/lib/store/useDraftStore";
import { parseCanvasDocument } from "@/lib/canvas/useCanvasEditorState";

export interface WorkspaceSearchHit {
  noteId: string;
  title: string;
  path: string;
  snippet: string;
  score: number;
}

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "but", "is", "are", "was", "were", "of", "to", "in", "on",
  "for", "with", "about", "my", "me", "i", "what", "how", "do", "does", "did", "it", "this",
  "that", "these", "those", "be", "as", "at", "by", "from", "not", "can", "you", "your",
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/** Strips a note's stored format down to plain, searchable text — HTML
 *  tags for rich notes, JSON structure for canvases — so scoring and
 *  snippets aren't polluted by markup. */
export function extractPlainText(content: string, type: Note["type"]): string {
  if (!content) return "";
  if (type === "note") {
    return content
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
  if (type === "canvas") {
    const doc = parseCanvasDocument(content);
    const parts: string[] = [];
    for (const el of doc.elements) {
      if ("text" in el && el.text) parts.push(el.text);
      if (el.type === "table") parts.push(el.cells.flat().join(" "));
      if (el.type === "file-link") parts.push(el.fileName);
    }
    return parts.join(" ");
  }
  return content;
}

/** Reads the freshest available content for a note: an in-progress draft
 *  first (same source editors use — see useDraftStore), then disk via its
 *  file handle, then the in-memory fallback used for cloud/mock notes. */
export async function readNoteContent(note: Note): Promise<string> {
  const draft = useDraftStore.getState().getDraft(note.id);
  if (draft !== undefined) return draft;

  const handle = useWorkspaceStore.getState().getFileHandle(note.id);
  if (handle) {
    try {
      return await readFile(handle);
    } catch {
      return "";
    }
  }
  return useWorkspaceStore.getState().noteContents[note.id] ?? "";
}

function buildSnippet(plainText: string, terms: string[]): string {
  const lower = plainText.toLowerCase();
  let hitIndex = -1;
  for (const term of terms) {
    const idx = lower.indexOf(term);
    if (idx !== -1 && (hitIndex === -1 || idx < hitIndex)) hitIndex = idx;
  }
  if (hitIndex === -1) return plainText.slice(0, 160).trim();
  const start = Math.max(0, hitIndex - 60);
  const end = Math.min(plainText.length, hitIndex + 140);
  return (start > 0 ? "…" : "") + plainText.slice(start, end).trim() + (end < plainText.length ? "…" : "");
}

export interface WorkspaceSearchOptions {
  /** Folder paths (per workspace) to skip — from Settings → AI. */
  excludedFolders?: string[];
  limit?: number;
}

export async function searchWorkspaceNotes(
  query: string,
  notes: Note[],
  { excludedFolders = [], limit = 6 }: WorkspaceSearchOptions = {}
): Promise<{ hits: WorkspaceSearchHit[]; scannedCount: number }> {
  const terms = tokenize(query);
  if (terms.length === 0) return { hits: [], scannedCount: 0 };

  const candidates = notes.filter(
    (n) => n.type !== "canvas" || true // canvases are searchable too — filtered below only by folder
  ).filter((n) => !excludedFolders.some((folder) => n.path.startsWith(folder)));

  const scored: WorkspaceSearchHit[] = [];

  for (const note of candidates) {
    const raw = await readNoteContent(note);
    if (!raw) continue;
    const plainText = extractPlainText(raw, note.type);
    const lowerText = plainText.toLowerCase();
    const lowerTitle = note.title.toLowerCase();

    let score = 0;
    for (const term of terms) {
      if (lowerTitle.includes(term)) score += 8;
      const matches = lowerText.split(term).length - 1;
      score += Math.min(matches, 10); // diminishing returns past 10 hits
    }
    if (score === 0) continue;

    scored.push({
      noteId: note.id,
      title: note.title,
      path: note.path,
      snippet: buildSnippet(plainText, terms),
      score,
    });
  }

  scored.sort((a, b) => b.score - a.score);
  return { hits: scored.slice(0, limit), scannedCount: candidates.length };
}
