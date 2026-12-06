import type { CanvasElement, Point, TextElement, StickyElement } from "@/lib/canvas/types";
import { isTextEditable } from "@/lib/canvas/types";
import { newElementId } from "@/lib/canvas/elementFactory";
import { CATPPUCCIN_MOCHA_COLORS } from "@/lib/editor/catppuccinMocha";

// A small curated rotation (not the full 14-color palette) so generated
// boards read as intentionally varied rather than randomly colorful.
const NOTE_COLOR_ROTATION = ["#f9e2af", "#a6e3a1", "#89dceb", "#f5c2e7", "#fab387", "#b4befe"];

export interface GeneratedNote {
  text: string;
  color?: string;
}

export interface CanvasContextItem {
  id: string;
  text: string;
}

// ---------------------------------------------------------------------
// Generate — turn a freeform prompt into a set of sticky notes
// ---------------------------------------------------------------------

export function buildGenerateRequest(instruction: string) {
  return {
    system:
      "You turn a request into a small set of sticky notes for a visual whiteboard. Break the " +
      "request down into distinct, concrete items — steps, ideas, pros/cons, categories, whatever " +
      "structure actually fits the request. Each note should be short: a phrase or one short " +
      "sentence a person could read on a sticky note at a glance, not a paragraph. Produce as many " +
      "notes as the content genuinely calls for, typically between 3 and 10 — don't pad the count or " +
      "artificially split a simple idea into fragments. Respond with ONLY a JSON object of the exact " +
      'shape {"notes":[{"text":"..."}]} — no markdown fences, no commentary, no trailing text.',
    prompt: instruction,
    maxTokens: 800,
  };
}

export function parseGeneratedNotes(raw: string): GeneratedNote[] {
  const parsed = safeParseJSON(raw);
  const rawNotes = parsed?.notes;
  if (!Array.isArray(rawNotes) || rawNotes.length === 0) {
    throw new Error("Couldn't understand the AI's response — try rephrasing your request.");
  }
  const notes: GeneratedNote[] = [];
  for (const entry of rawNotes as unknown[]) {
    const item = entry as { text?: unknown };
    if (typeof item?.text === "string" && item.text.trim().length > 0) {
      notes.push({ text: item.text.trim() });
    }
  }
  return notes.slice(0, 24);
}

// ---------------------------------------------------------------------
// Organize — group existing elements and lay them out in columns
// ---------------------------------------------------------------------

export function buildOrganizeRequest(items: CanvasContextItem[]) {
  const numbered = items.map((item, i) => `${i}: ${item.text || "(untitled element)"}`).join("\n");
  return {
    system:
      "You organize a whiteboard's contents into a small number of clearly labeled groups (columns). " +
      "You'll be given a numbered list of the items currently on the board. Decide sensible group " +
      "labels (e.g. by theme, by status, by category — whatever grouping actually fits this " +
      "content) and assign every item's number to exactly one group. Use as few groups as make " +
      "sense, typically 2-5. Respond with ONLY a JSON object of the exact shape " +
      '{"groups":[{"label":"...","items":[0,2,5]}]} where the numbers are the item indices given — ' +
      "no markdown fences, no commentary.",
    prompt: numbered,
    maxTokens: 600,
  };
}

export interface OrganizeGroup {
  label: string;
  ids: string[];
}

export function parseOrganizeGroups(raw: string, items: CanvasContextItem[]): OrganizeGroup[] {
  const parsed = safeParseJSON(raw);
  const rawGroups = parsed?.groups;
  if (!Array.isArray(rawGroups) || rawGroups.length === 0) {
    throw new Error("Couldn't understand the AI's response — try again.");
  }
  const groups: OrganizeGroup[] = [];
  for (const entry of rawGroups as unknown[]) {
    const g = entry as { label?: unknown; items?: unknown };
    if (typeof g?.label !== "string" || !Array.isArray(g.items)) continue;
    const ids = (g.items as unknown[])
      .filter((i): i is number => Number.isInteger(i) && (i as number) >= 0 && (i as number) < items.length)
      .map((i) => items[i].id);
    if (ids.length > 0) groups.push({ label: g.label.trim() || "Group", ids });
  }
  return groups;
}

// ---------------------------------------------------------------------
// Explain — plain conversational answer about the board's contents
// ---------------------------------------------------------------------

export function buildExplainRequest(items: CanvasContextItem[]) {
  const listing = items.length > 0 ? items.map((i) => `- ${i.text}`).join("\n") : "(the board is empty)";
  return {
    system:
      "You're looking at the text contents of a visual whiteboard (a canvas of sticky notes, text " +
      "boxes, and tables — layout and connections aren't included, just their text). Explain what " +
      "the board appears to be about and how the pieces relate, in a few short sentences. If it's " +
      "genuinely empty or just fragments with no clear structure, say so plainly rather than " +
      "inventing structure that isn't there.",
    prompt: listing,
    maxTokens: 400,
  };
}

// ---------------------------------------------------------------------
// Shared: extracting text + building/placing elements
// ---------------------------------------------------------------------

export function extractCanvasContext(elements: CanvasElement[]): CanvasContextItem[] {
  return elements
    .map((el) => {
      if (isTextEditable(el)) return { id: el.id, text: el.text };
      if (el.type === "table") return { id: el.id, text: el.cells.flat().filter(Boolean).join(" / ") };
      if (el.type === "file-link") return { id: el.id, text: el.fileName };
      return null;
    })
    .filter((item): item is CanvasContextItem => !!item && item.text.trim().length > 0);
}

const STICKY_WIDTH = 180;
const STICKY_HEIGHT = 140;
const GRID_GUTTER = 24;
const GRID_COLUMNS = 4;

export function buildStickyGrid(notes: GeneratedNote[], origin: Point): StickyElement[] {
  return notes.map((note, i) => {
    const col = i % GRID_COLUMNS;
    const row = Math.floor(i / GRID_COLUMNS);
    return {
      id: newElementId(),
      type: "sticky",
      x: origin.x + col * (STICKY_WIDTH + GRID_GUTTER),
      y: origin.y + row * (STICKY_HEIGHT + GRID_GUTTER),
      width: STICKY_WIDTH,
      height: STICKY_HEIGHT,
      rotation: 0,
      strokeColor: "transparent",
      fillColor: note.color && CATPPUCCIN_MOCHA_COLORS.some((c) => c.hex === note.color)
        ? note.color
        : NOTE_COLOR_ROTATION[i % NOTE_COLOR_ROTATION.length],
      strokeWidth: 0,
      opacity: 1,
      text: note.text,
      fontSize: 15,
    };
  });
}

const COLUMN_WIDTH = 240;
const COLUMN_GUTTER = 60;
const ROW_GUTTER = 20;
const LABEL_HEIGHT = 32;

/** Returns per-element target positions plus a label element for each
 *  group, given each group's current elements (looked up by id) — pure
 *  layout math, no store dependency, so it's easy to preview before
 *  applying. */
export function layoutOrganizeGroups(
  groups: OrganizeGroup[],
  elementsById: Map<string, CanvasElement>,
  origin: Point
): { moves: { id: string; x: number; y: number }[]; labels: TextElement[] } {
  const moves: { id: string; x: number; y: number }[] = [];
  const labels: TextElement[] = [];

  groups.forEach((group, colIndex) => {
    const colX = origin.x + colIndex * (COLUMN_WIDTH + COLUMN_GUTTER);
    labels.push({
      id: newElementId(),
      type: "text",
      x: colX,
      y: origin.y,
      width: COLUMN_WIDTH,
      height: LABEL_HEIGHT,
      rotation: 0,
      strokeColor: "#89b4fa",
      fillColor: "transparent",
      strokeWidth: 0,
      opacity: 1,
      text: group.label,
      fontSize: 18,
      textAlign: "left",
    });

    let cursorY = origin.y + LABEL_HEIGHT + ROW_GUTTER;
    for (const id of group.ids) {
      const el = elementsById.get(id);
      if (!el) continue;
      moves.push({ id, x: colX, y: cursorY });
      cursorY += el.height + ROW_GUTTER;
    }
  });

  return { moves, labels };
}

function safeParseJSON(raw: string): { notes?: unknown[]; groups?: unknown[] } | null {
  // Models occasionally wrap JSON in a markdown fence despite instructions
  // not to — strip it defensively rather than failing on an easy case.
  const cleaned = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}
