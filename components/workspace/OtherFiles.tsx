"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, File } from "lucide-react";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { pathBasename, pathDirname } from "@/lib/fs/fileSystemAccess";

/** Folders full of photos can hold thousands; the list stays quick. */
const MAX_ROWS = 500;

interface OtherFilesProps {
  workspaceId: string;
  /** Paths relative to the workspace root. */
  paths: string[];
}

/** The grey row under a folder's notes: the files that are really in there
 *  but that Z-Note can't open. Folded into one row until pressed. */
export function OtherFiles({ workspaceId, paths }: OtherFilesProps) {
  const [open, setOpen] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const Chevron = open ? ChevronDown : ChevronRight;

  return (
    <div className="mt-1 border-t border-line dark:border-lineDark pt-1">
      <button
        aria-expanded={open}
        onClick={() => {
          setRefused(null);
          setOpen(!open);
          // Files may have been added or removed outside Z-Note.
          if (!open) void useWorkspaceStore.getState().refreshWorkspace(workspaceId);
        }}
        className="w-full flex items-center gap-1 px-1 py-1 text-sm text-left rounded-sm bg-line/50 dark:bg-lineDark/60 text-graphite dark:text-graphiteDark hover:bg-line dark:hover:bg-lineDark"
      >
        <Chevron size={13} className="shrink-0" />
        <span className="flex-1 truncate">Other files</span>
        <span className="pr-1 text-xs tabular-nums">{paths.length}</span>
      </button>

      {open && (
        <ul className="max-h-60 overflow-y-auto zn-scroll">
          {paths.slice(0, MAX_ROWS).map((path) => (
            <li key={path}>
              <button
                title={path}
                onClick={() => setRefused(refused === path ? null : path)}
                className="w-full flex items-center gap-2 py-1 pl-6 pr-2 text-sm text-left rounded-sm text-graphite dark:text-graphiteDark hover:bg-line/50 dark:hover:bg-lineDark/60"
              >
                <File size={14} className="shrink-0" />
                <span className="truncate">{pathBasename(path)}</span>
                {pathDirname(path) && <span className="ml-auto max-w-[45%] shrink-0 truncate text-xs">{pathDirname(path)}</span>}
              </button>
              {refused === path && (
                <p role="status" className="pl-[46px] pr-2 pb-1 text-xs text-graphite dark:text-graphiteDark">
                  Unable to open this kind of file.
                </p>
              )}
            </li>
          ))}
          {paths.length > MAX_ROWS && (
            <li className="pl-6 pr-2 py-1 text-xs text-graphite dark:text-graphiteDark">and {paths.length - MAX_ROWS} more</li>
          )}
        </ul>
      )}
    </div>
  );
}
