"use client";

import { useTabsStore } from "@/lib/store/useTabsStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { NoteEditorRouter } from "@/components/editor/NoteEditorRouter";
import { useRemoteNote } from "@/lib/useRemoteNote";

/**
 * NOTE ON ARCHITECTURE: the primary pane's content comes from Next.js
 * routing (app/(workspace)/note/[id]/page.tsx etc.), which is what keeps
 * the URL, browser back/forward, and deep links working. A second pane
 * can't also own the URL, so it reads its active note straight from
 * useTabsStore/useWorkspaceStore instead — and, for cloud and shared
 * notes, fetches it with the same hook the pages use (useRemoteNote).
 * This means the secondary pane doesn't currently get its own shareable
 * URL or history entry — flagged as a known gap, not a bug. If
 * deep-linkable split views become a requirement, the likely fix is a
 * `?secondary=<id>` search param synced from this component rather than
 * a second dynamic route.
 */
export function SplitPane() {
  const secondaryId = useTabsStore((s) => s.activeTabByPane.secondary);
  const localNote = useWorkspaceStore((s) => s.notes.find((n) => n.id === secondaryId));
  const remote = useRemoteNote(secondaryId ?? null, localNote);

  const message = (text: string) => (
    <div className="h-full flex items-center justify-center text-sm text-graphite dark:text-graphiteDark">{text}</div>
  );

  if (remote.loading) return message(remote.isShared ? "Loading shared note…" : "Loading from the cloud…");
  if (remote.unavailable) return message(remote.error ?? "This file isn't available — it may have been removed from the cloud.");
  if (!remote.note) return message("Select a tab for the second pane.");

  return <NoteEditorRouter note={remote.note} />;
}
