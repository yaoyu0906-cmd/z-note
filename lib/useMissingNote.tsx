"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { parseCloudNoteId } from "@/lib/cloudNote";
import { noteHref } from "@/lib/useOpenNote";
import { useTabsStore } from "@/lib/store/useTabsStore";

/** decodeURIComponent that doesn't throw on a malformed address (e.g.
 *  "/note/%E0%A4") — that just becomes an id no note has. */
export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export type MissingNoteState = "redirecting" | "restoring" | "missing";

/**
 * What a /note/<id> or /canvas/<id> page shows when <id> isn't a note
 * that's open right now. It never shows an empty editor in its place:
 * typing into one would save over the real file once its folder finished
 * opening (or save nowhere at all).
 *  - "redirecting": the note was renamed or moved this session; the page
 *    moves to its new address.
 *  - "restoring": folders from last time are still being reopened after
 *    a page load; the note may appear in a moment.
 *  - "missing": it doesn't exist here (deleted, folder not open on this
 *    device, or a made-up address).
 * Returns null when the note was found.
 */
export function useMissingNote(id: string, found: boolean): MissingNoteState | null {
  const router = useRouter();
  const restoring = useWorkspaceStore((s) => s.restoring);
  const notes = useWorkspaceStore((s) => s.notes);
  const renamedIds = useTabsStore((s) => s.renamedIds);

  let target: string | null = null;
  if (!found) {
    let next = renamedIds[id];
    const seen = new Set([id]);
    while (next && !seen.has(next)) {
      seen.add(next);
      target = next;
      next = renamedIds[next];
    }
  }
  const targetNote = target ? notes.find((n) => n.id === target) : undefined;
  // Saved to the cloud: that id isn't in `notes`, its page fetches it.
  const inCloud = target ? parseCloudNoteId(target) : null;
  const href = targetNote
    ? noteHref(targetNote.id, targetNote.type)
    : target && inCloud
      ? noteHref(target, inCloud.path.endsWith(".canvas") ? "canvas" : "note")
      : null;

  useEffect(() => {
    if (href) router.replace(href);
  }, [href, router]);

  if (found) return null;
  if (href) return "redirecting";
  if (restoring) return "restoring";
  return "missing";
}

export function MissingNoteMessage({ state, kind = "note" }: { state: MissingNoteState; kind?: "note" | "canvas" }) {
  const text =
    state === "missing"
      ? `This ${kind} isn't available here. It may have been renamed, moved or deleted, or its folder isn't open on this device.`
      : state === "restoring"
        ? "Opening your folders…"
        : "";
  return (
    <div className="flex h-full items-center justify-center px-6 text-center text-sm text-graphite dark:text-graphiteDark">
      {text}
    </div>
  );
}
