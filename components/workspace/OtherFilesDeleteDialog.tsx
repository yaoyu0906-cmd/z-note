"use client";

import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui";
import { pathBasename } from "@/lib/fs/fileSystemAccess";

const NAMES_SHOWN = 3;

interface OtherFilesDeleteDialogProps {
  name: string;
  /** Files in the folder that Z-Note can't open. */
  paths: string[];
  onClose: () => void;
  onConfirm: () => void;
}

/** Shown before deleting a folder that also holds files Z-Note can't open,
 *  which the tree doesn't show inside the folder itself. */
export function OtherFilesDeleteDialog({ name, paths, onClose, onConfirm }: OtherFilesDeleteDialogProps) {
  const more = paths.length - NAMES_SHOWN;
  return (
    <Dialog open onClose={onClose} label={`Delete “${name}”?`}>
      <div className="p-4 space-y-3">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-ink dark:text-inkDark">
            “{name}” has {paths.length === 1 ? "a file" : `${paths.length} files`} Z-Note can&apos;t open
          </h2>
          <p className="text-xs text-graphite dark:text-graphiteDark">
            Deleting the folder deletes {paths.length === 1 ? "it" : "them"} too. Look under “Other files” in the
            sidebar to check first.
          </p>
        </div>
        <ul className="text-xs text-ink dark:text-inkDark space-y-0.5">
          {paths.slice(0, NAMES_SHOWN).map((path) => (
            <li key={path} data-tip={path} className="truncate">
              {pathBasename(path)}
            </li>
          ))}
          {more > 0 && <li className="text-graphite dark:text-graphiteDark">and {more} more</li>}
        </ul>
        <p className="text-xs text-graphite dark:text-graphiteDark">You can restore everything from the Trash for 30 days.</p>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" size="sm" onClick={onConfirm}>
            Delete folder
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
