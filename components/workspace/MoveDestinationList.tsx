"use client";

import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { flattenFolderPaths } from "@/lib/fs/fileSystemAccess";
import { FolderPickList } from "@/components/workspace/FolderPickList";

interface MoveDestinationListProps {
  /** Excludes this workspace's own path (and anything nested under it) from
   *  the list — used when moving a folder, so it can't be dropped into
   *  itself or one of its own descendants. */
  excludeWorkspaceId?: string;
  excludePath?: string;
  onSelect: (workspaceId: string, folderPath: string) => void;
}

export function MoveDestinationList({ excludeWorkspaceId, excludePath, onSelect }: MoveDestinationListProps) {
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const groups = workspaces.map((ws) => ({
    key: ws.id,
    label: ws.name,
    folders: (ws.folderTree ? flattenFolderPaths(ws.folderTree) : [""]).filter(
      (p) => !(excludeWorkspaceId === ws.id && (p === excludePath || p.startsWith(`${excludePath}/`)))
    ),
  }));
  return (
    <div className="max-h-52 overflow-y-auto zn-scroll">
      <FolderPickList groups={groups} onPick={onSelect} />
    </div>
  );
}
