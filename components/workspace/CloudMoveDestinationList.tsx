"use client";

import { useEffect, useState } from "react";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useCloudWorkspaceStore, cloudGroupLabel } from "@/lib/store/useCloudWorkspaceStore";
import { fetchAllCloudEntries } from "@/lib/sync";

interface CloudMoveDestinationListProps {
  /** Where the item is now: its own folder isn't offered, and a folder
   *  can't go into itself. */
  workspaceName: string;
  path: string;
  isFolder: boolean;
  onSelect: (workspaceName: string, folderPath: string) => void;
}

/** Cloud folders something can be moved into, grouped by cloud group —
 *  the cloud version of MoveDestinationList. */
export function CloudMoveDestinationList({ workspaceName, path, isFolder, onSelect }: CloudMoveDestinationListProps) {
  const names = useCloudWorkspaceStore((s) => s.names);
  const shownLabels = useCloudWorkspaceStore((s) => s.shownLabels);
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const [groups, setGroups] = useState<{ key: string; folders: string[] }[] | null>(null);

  useEffect(() => {
    const userId = useAuthStore.getState().user?.id;
    if (!userId) return;
    let cancelled = false;
    fetchAllCloudEntries(userId)
      .then((entries) => {
        if (cancelled) return;
        const byGroup = new Map<string, Set<string>>();
        for (const e of entries) {
          const set = byGroup.get(e.workspaceName) ?? new Set<string>([""]);
          // Folder rows, plus folders implied by a file's path.
          const parts = e.path.split("/");
          const upTo = e.isFolder ? parts.length : parts.length - 1;
          for (let i = 1; i <= upTo; i++) set.add(parts.slice(0, i).join("/"));
          byGroup.set(e.workspaceName, set);
        }
        setGroups([...byGroup.entries()].map(([key, set]) => ({ key, folders: [...set].sort((a, b) => a.localeCompare(b)) })));
      })
      .catch(() => setGroups([]));
    return () => {
      cancelled = true;
    };
  }, []);

  const parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";

  if (groups === null) return <p className="px-3 py-1 text-xs text-graphite dark:text-graphiteDark">Loading…</p>;

  return (
    <div className="max-h-52 overflow-y-auto zn-scroll">
      {groups.map(({ key, folders }) => {
        const visible = folders.filter((f) => {
          if (key !== workspaceName) return true;
          if (f === parent) return false; // already there
          return !(isFolder && (f === path || f.startsWith(`${path}/`)));
        });
        if (visible.length === 0) return null;
        return (
          <div key={key}>
            <p className="px-3 pt-1.5 pb-0.5 text-[10px] uppercase tracking-wide text-graphite dark:text-graphiteDark truncate">
              {shownLabels[key] ?? cloudGroupLabel(names, workspaces, key)}
            </p>
            {visible.map((f) => (
              <button
                key={f || "__root__"}
                onClick={() => onSelect(key, f)}
                className="w-full text-left px-3 py-1 text-xs text-ink dark:text-inkDark hover:bg-accentSoft dark:hover:bg-accentSoftDark truncate"
              >
                {f || "(top level)"}
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}
