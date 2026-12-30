"use client";

import { useEffect, useState } from "react";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useCloudWorkspaceStore, cloudGroupLabel } from "@/lib/store/useCloudWorkspaceStore";
import { cloudFolders } from "@/lib/cloudCreate";
import { fetchAllCloudEntries } from "@/lib/sync";
import { FolderPickList } from "@/components/workspace/FolderPickList";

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
  const [groups, setGroups] = useState<Record<string, string[]> | null>(null);

  useEffect(() => {
    const userId = useAuthStore.getState().user?.id;
    if (!userId) return;
    let cancelled = false;
    fetchAllCloudEntries(userId)
      .then((entries) => !cancelled && setGroups(cloudFolders(entries)))
      .catch(() => !cancelled && setGroups({}));
    return () => {
      cancelled = true;
    };
  }, []);

  if (groups === null) return <p className="px-3 py-1 text-xs text-graphite dark:text-graphiteDark">Loading…</p>;

  const parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  return (
    <div className="max-h-52 overflow-y-auto zn-scroll">
      <FolderPickList
        groups={Object.entries(groups).map(([key, folders]) => ({
          key,
          label: shownLabels[key] ?? cloudGroupLabel(names, workspaces, key),
          folders: folders.filter((f) => !(key === workspaceName && isFolder && (f === path || f.startsWith(`${path}/`)))),
          off: key === workspaceName ? [parent] : [], // already there
        }))}
        onPick={onSelect}
      />
    </div>
  );
}
