"use client";

import { useEffect, useState } from "react";
import { Pencil } from "lucide-react";
import type { NoteType } from "@/lib/types/note";
import { fileNameProblem } from "@/lib/fileName";

interface EditableFilenameProps {
  title: string;
  path: string;
  /** Fixes which extension this note keeps — editing the path only ever
   *  changes the folder/name portion, never the type of file it is. */
  type: NoteType;
  /** Resolves to a message when the rename couldn't be done. */
  onRename: (updates: { title?: string; path?: string }) => Promise<string | null | void> | void;
}

const EXTENSION: Record<NoteType, string> = {
  md: ".md",
  txt: ".txt",
  note: ".note",
  canvas: ".canvas",
};

/** Strips a trailing recognized-or-not extension so the editable field
 *  only ever shows/accepts the folder+name portion of the path. A name
 *  that starts with a dot (".notes") is a name, not an extension. */
function stripExtension(path: string): string {
  return path.replace(/([^/\\])\.[^./\\]+$/, "$1");
}

/**
 * One box: the file's name (and folder, as "folder/name"). A note's title
 * IS its file name — a separate title field used to change only the
 * label in the tab and sidebar, which then reset to the file name on the
 * next reload, so it looked like renaming didn't work.
 */
export function EditableFilename({ path, type, onRename }: EditableFilenameProps) {
  const extension = EXTENSION[type];
  const [editing, setEditing] = useState(false);
  const [pathValue, setPathValue] = useState(stripExtension(path));
  const [error, setError] = useState<string | null>(null);
  // The message goes away after a while, or as soon as the name changes.
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 6000);
    return () => clearTimeout(t);
  }, [error]);
  useEffect(() => setError(null), [path]);

  function commit() {
    if (!editing) return;
    setEditing(false);
    // Whatever the person typed (including any extension-looking suffix),
    // the file always keeps its original type — only the name/folder can
    // change here. Empty or unchanged: nothing happens.
    // Each folder/name part is checked like any other name box, so an
    // empty or reserved name says why instead of quietly snapping back.
    const typed = pathValue.trim().replace(/^\/+|\/+$/g, "");
    const problem = typed.split("/").map((part) => fileNameProblem(part)).find(Boolean);
    if (problem) {
      setPathValue(stripExtension(path));
      if (typed !== stripExtension(path)) setError(problem);
      return;
    }
    const cleanBase = stripExtension(typed);
    const newPath = `${cleanBase}${extension}`;
    if (!cleanBase || newPath === path) {
      setPathValue(stripExtension(path));
      return;
    }
    setError(null);
    Promise.resolve(onRename({ path: newPath, title: cleanBase.split("/").pop() || cleanBase }))
      .then((problem) => {
        if (typeof problem === "string") setError(problem);
      })
      .catch(() => setError("Couldn't rename it. Try again."));
  }

  function cancel() {
    setPathValue(stripExtension(path));
    setEditing(false);
  }

  if (editing) {
    return (
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-0.5">
          <input
            autoFocus
            aria-label="File name"
            value={pathValue}
            onChange={(e) => setPathValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              if (e.key === "Escape") cancel();
            }}
            onBlur={commit}
            onFocus={(e) => e.currentTarget.select()}
            className="text-sm font-mono bg-transparent border-b border-accent dark:border-accentDark outline-none text-ink dark:text-inkDark w-56"
            placeholder="file name"
          />
          {/* Extension is fixed to the note's type — shown, not editable. */}
          <span className="text-xs font-mono text-graphite dark:text-graphiteDark select-none">
            {extension}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3 min-w-0">
    <button
      onClick={() => {
        setPathValue(stripExtension(path));
        setEditing(true);
      }}
      className="group flex items-center gap-1.5 text-left"
      data-tip="Rename or move"
    >
      <span className="text-sm text-graphite dark:text-graphiteDark font-mono">{path}</span>
      <Pencil
        size={11}
        className="text-graphite dark:text-graphiteDark opacity-0 group-hover:opacity-100"
      />
    </button>
      {error && (
        <span role="alert" className="text-xs text-red-600 dark:text-red-400 truncate">
          {error}
        </span>
      )}
    </div>
  );
}
