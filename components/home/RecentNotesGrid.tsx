"use client";

import { useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { FILE_ICON } from "@/components/workspace/fileTypes";
import { visibleRecent } from "@/lib/recent";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useCloudPinsStore } from "@/lib/store/useCloudPinsStore";
import { updateRecent, useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { noteHref } from "@/lib/useOpenNote";

function openedOn(time: number): string {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(time).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  return new Date(time).toLocaleDateString(undefined, { weekday: "long" });
}

/** What was opened in the last week, 3 at most (lib/recent.ts). */
export function RecentNotesGrid() {
  const router = useRouter();
  const recent = useWorkspaceStore((s) => s.recent);
  const notes = useWorkspaceStore((s) => s.notes);
  const signedIn = useAuthStore((s) => s.status === "signed-in");
  const known = useCloudPinsStore((s) => s.known);
  // Remembered in this browser; read after mount (the server has none).
  useEffect(() => updateRecent((list) => list), []);

  const shown = useMemo(
    () =>
      visibleRecent(recent, (item) => {
        const now = notes.find((n) => n.id === item.id) ?? (signedIn ? known[item.id] : undefined);
        return now ? { ...item, title: now.title, type: now.type } : null;
      }),
    [recent, notes, signedIn, known]
  );
  if (shown.length === 0) return null;

  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold text-ink dark:text-inkDark">Recent</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        {shown.map((item) => {
          const Icon = FILE_ICON[item.type];
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => router.push(noteHref(item.id, item.type))}
              className="min-w-0 rounded-md border border-line bg-white p-3 text-left transition-colors hover:border-accent dark:border-lineDark dark:bg-surfaceDark dark:hover:border-accentDark"
            >
              <span className="flex items-center gap-1.5 text-sm font-medium text-ink dark:text-inkDark">
                <Icon size={14} className="shrink-0 text-accent dark:text-accentDark" />
                <span className="truncate" data-tip-cut={item.title}>
                  {item.title}
                </span>
              </span>
              <span className="mt-1 block text-xs text-graphite dark:text-graphiteDark">{openedOn(item.openedAt)}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
