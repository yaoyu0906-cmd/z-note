"use client";

import { useState } from "react";
import { File } from "lucide-react";
import { Fold } from "@/components/ui";
import { TreeHint, TreeRow } from "@/components/workspace/TreeRow";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { pathBasename, pathDirname } from "@/lib/fs/fileSystemAccess";

/** Folders full of photos can hold thousands; the list stays quick. */
const MAX_ROWS = 500;

interface OtherFilesProps {
  workspaceId: string;
  /** Paths relative to the workspace root. */
  paths: string[];
}

/** The last row under a workspace's notes: the files that are really in
 *  there but that Z-Note can't open. Closed until pressed. */
export function OtherFiles({ workspaceId, paths }: OtherFilesProps) {
  const [open, setOpen] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  return (
    <div>
      <TreeRow
        depth={1}
        kind="section"
        icon={File}
        label="Other files"
        open={open}
        onPress={() => {
          setRefused(null);
          setOpen(!open);
          // Files may have been added or removed outside Z-Note.
          if (!open) void useWorkspaceStore.getState().refreshWorkspace(workspaceId);
        }}
        badge={<span className="text-xs tabular-nums text-graphite dark:text-graphiteDark">{paths.length}</span>}
      />
      <Fold open={open}>
        <div className="max-h-60 overflow-y-auto zn-scroll">
          {paths.slice(0, MAX_ROWS).map((path) => (
            <div key={path}>
              <TreeRow
                depth={2}
                kind="section"
                icon={File}
                label={pathBasename(path)}
                tip={pathDirname(path) ? path : undefined}
                onPress={() => setRefused(refused === path ? null : path)}
              />
              {refused === path && (
                <div role="status">
                  <TreeHint depth={3}>Z-Note can&apos;t open this kind of file.</TreeHint>
                </div>
              )}
            </div>
          ))}
          {paths.length > MAX_ROWS && <TreeHint depth={2}>and {paths.length - MAX_ROWS} more</TreeHint>}
        </div>
      </Fold>
    </div>
  );
}
