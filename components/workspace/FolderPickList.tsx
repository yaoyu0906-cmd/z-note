"use client";

import { Check, Folder } from "lucide-react";

export interface FolderPickGroup {
  key: string;
  label: string;
  /** Paths; "" is the workspace itself. */
  folders: string[];
  /** Paths that can't be picked (the item is already there). */
  off?: string[];
}

/** Picking a folder: each workspace in bold, its folders under it. */
export function FolderPickList({
  groups,
  picked,
  onPick,
}: {
  groups: FolderPickGroup[];
  picked?: { key: string; folder: string } | null;
  onPick: (key: string, folder: string) => void;
}) {
  return (
    <>
      {groups.map(({ key, label, folders, off = [] }) =>
        folders.map((folder) => {
          const here = picked?.key === key && picked.folder === folder;
          const depth = folder ? folder.split("/").length : 0;
          return (
            <button
              key={`${key}\u0000${folder}`}
              type="button"
              disabled={off.includes(folder)}
              onClick={() => onPick(key, folder)}
              style={{ paddingLeft: 12 + depth * 14 }}
              className={`flex w-full items-center gap-1.5 py-1 pr-3 text-left text-[13px] outline-none hover:bg-accentSoft focus-visible:bg-accentSoft disabled:pointer-events-none disabled:opacity-50 dark:hover:bg-accentSoftDark dark:focus-visible:bg-accentSoftDark ${
                here ? "text-accent dark:text-accentDark" : "text-ink dark:text-inkDark"
              } ${folder ? "" : "font-semibold"}`}
            >
              {folder && <Folder size={14} className={`shrink-0 ${here ? "" : "text-graphite dark:text-graphiteDark"}`} />}
              <span className="min-w-0 flex-1 truncate">{folder ? folder.split("/").pop() : label}</span>
              {here && <Check size={13} className="shrink-0" />}
            </button>
          );
        })
      )}
    </>
  );
}
