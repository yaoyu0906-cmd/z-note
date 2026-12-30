"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { Button, Dialog, Input, useMenu } from "@/components/ui";
import { FILE_ICON, FILE_TYPES } from "@/components/workspace/fileTypes";
import { PlaceMenu } from "@/components/workspace/PlaceMenu";
import { newCloudFile } from "@/lib/cloudCreate";
import { fileNameProblem } from "@/lib/fileName";
import type { NewFilePlace } from "@/lib/newFilePlace";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useUIStore } from "@/lib/store/useUIStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import type { NoteType } from "@/lib/types/note";
import { useNewFilePlace } from "@/lib/useNewFilePlace";
import { noteHref, useOpenNote } from "@/lib/useOpenNote";

/** New file, wherever it goes: a folder on this computer, the cloud, or
 *  (with no folder open) this browser. */
export function NewFileDialog() {
  const target = useUIStore((s) => s.newFileDialogTarget);
  const closeDialog = useUIStore((s) => s.closeNewFileDialog);
  const current = useNewFilePlace();
  const signedIn = useAuthStore((s) => s.status === "signed-in");
  const canChoose = useWorkspaceStore((s) => s.workspaces.length > 0) || signedIn;
  const openNote = useOpenNote();
  const router = useRouter();
  const { menu, close: closeMenu, openFrom } = useMenu();

  const [title, setTitle] = useState("");
  const [type, setType] = useState<NoteType>("md");
  /** Picked in this window; otherwise it starts where it was opened from. */
  const [picked, setPicked] = useState<NewFilePlace | null>(null);
  const [creating, setCreating] = useState(false);
  const [made, setMade] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const open = target !== null;
  const place = picked ?? (target && target !== "default" ? target : current.place);

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setType("md");
    setPicked(null);
    setFailed(null);
    setMade(false);
  }, [open]);

  // No name is fine ("Untitled", then "Untitled (2)"). A name that can't be
  // used turns Create off and says why.
  const problem = title.trim() ? fileNameProblem(title) : null;
  const canCreate = !problem && !creating;

  async function handleCreate() {
    if (!canCreate) return;
    setCreating(true);
    setFailed(null);
    const name = title.trim() || "Untitled";
    try {
      if (place.kind === "cloud") {
        const id = await newCloudFile(place.group, place.folderPath, name, type);
        useUIStore.getState().requestFocusAtEnd(id);
        useUIStore.getState().setSidebarTab("cloud");
        router.push(noteHref(id, type));
      } else {
        const local = place.kind === "local" ? place : null;
        const note = await useWorkspaceStore.getState().createNote(name, type, local?.workspaceId, local?.folderPath);
        useUIStore.getState().requestFocusAtEnd(note.id);
        useUIStore.getState().setSidebarTab("local");
        openNote(note);
      }
      setMade(true);
      closeDialog();
    } catch (err) {
      setFailed("Couldn't make the file. Try again.");
      console.error("Creating the file failed.", err);
    } finally {
      setCreating(false);
    }
  }

  return (
    <Dialog open={open} onClose={closeDialog} label="New file" returnFocus={!made}>
      <div className="space-y-3 p-4">
        <h2 className="text-sm font-semibold text-ink dark:text-inkDark">New file</h2>
        <Input
          autoFocus
          aria-label="Name"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void handleCreate();
          }}
          placeholder="Name (optional)"
        />
        {problem && <p className="text-xs text-red-600 dark:text-red-400">{problem}</p>}
        <div className="grid grid-cols-2 gap-2">
          {FILE_TYPES.map(({ type: t, label, hint }) => {
            const Icon = FILE_ICON[t];
            return (
              <button
                key={t}
                type="button"
                aria-pressed={type === t}
                onClick={() => setType(t)}
                className={`flex items-center gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                  type === t
                    ? "border-accent bg-accentSoft text-accent dark:border-accentDark dark:bg-accentSoftDark dark:text-accentDark"
                    : "border-line text-ink hover:bg-accentSoft dark:border-lineDark dark:text-inkDark dark:hover:bg-accentSoftDark"
                }`}
              >
                <Icon size={15} className="shrink-0" />
                <span className="flex-1">{label}</span>
                <span className="text-xs">{hint}</span>
              </button>
            );
          })}
        </div>

        {canChoose ? (
          <button
            type="button"
            aria-haspopup="menu"
            onClick={(e) => openFrom(e, null)}
            className="flex w-full items-center gap-1.5 rounded-md border border-line px-3 py-2 text-left text-sm text-graphite transition-colors hover:border-accent dark:border-lineDark dark:text-graphiteDark dark:hover:border-accentDark"
          >
            <span className="min-w-0 flex-1 truncate">
              {place.kind === "browser" ? "Kept in " : "Adds to "}
              <span className="font-medium text-ink dark:text-inkDark">{current.labelFor(place)}</span>
            </span>
            <ChevronDown size={14} className="shrink-0" />
          </button>
        ) : (
          <p className="text-xs text-graphite dark:text-graphiteDark">
            No folder is open, so it&apos;s kept in this browser. You can save it to a folder later.
          </p>
        )}
        {failed && <p className="text-xs text-red-600 dark:text-red-400">{failed}</p>}

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" size="sm" onClick={closeDialog}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" onClick={() => void handleCreate()} disabled={!canCreate}>
            Create
          </Button>
        </div>
        {menu && <PlaceMenu place={place} position={menu} onClose={closeMenu} onPick={setPicked} />}
      </div>
    </Dialog>
  );
}
