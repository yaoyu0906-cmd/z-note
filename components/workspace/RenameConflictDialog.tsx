"use client";

import { useEffect, useState } from "react";
import { Button, Dialog } from "@/components/ui";
import { CloudNameTakenError } from "@/lib/sync";
import { LocalNameTakenError, useRenameConflictStore } from "@/lib/renameConflict";

/**
 * Asked when renaming a synced item from the Cloud list would give its
 * local copy a name that a different local file/folder already has (see
 * lib/renameConflict.ts). Nothing has been renamed yet when this shows.
 */
export function RenameConflictDialog() {
  const conflict = useRenameConflictStore((s) => s.conflict);
  const close = useRenameConflictStore((s) => s.close);
  const [thisName, setThisName] = useState("");
  const [otherName, setOtherName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setThisName(conflict?.suggestedThis ?? "");
    setOtherName(conflict?.suggestedOther ?? "");
    setError(null);
  }, [conflict]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      close();
    } catch (err) {
      setError(
        err instanceof LocalNameTakenError || err instanceof CloudNameTakenError
          ? `${err.message} Pick another name.`
          : "Couldn't rename it. Try again."
      );
      console.error("Rename failed.", err);
    } finally {
      setBusy(false);
    }
  }

  const kindWord = conflict?.error.isFolder ? "folder" : "file";
  const otherWord = conflict?.otherIsFolder ? "folder" : "file";
  const input =
    "flex-1 min-w-0 rounded border border-line dark:border-lineDark bg-transparent px-2 py-1 text-sm text-ink dark:text-inkDark outline-none";

  return (
    <Dialog label="That name is taken" open={conflict !== null} onClose={() => !busy && close()}>
      {conflict && (
        <div className="p-5">
          <h2 className="text-sm font-semibold text-ink dark:text-inkDark">
            Can&apos;t rename to “{conflict.error.wantedName}” yet
          </h2>
          <p className="mt-2 text-sm text-graphite dark:text-graphiteDark">
            You already have a different {otherWord} called “{conflict.error.wantedName}” in this folder on your
            computer. A synced {kindWord} and its cloud copy must have the same name, so choose one option
            below. Nothing has been renamed yet.
          </p>

          <p className="mt-4 text-xs font-medium text-ink dark:text-inkDark">
            Option 1: give “{conflict.currentName}” a different name
          </p>
          <div className="mt-1 flex items-center gap-2">
            <input value={thisName} onChange={(e) => setThisName(e.target.value)} className={input} disabled={busy} />
            <Button onClick={() => run(() => conflict.renameThis(thisName.trim()))} disabled={busy || !thisName.trim()}>
              Rename
            </Button>
          </div>

          {conflict.canRenameOther && (
            <>
              <p className="mt-4 text-xs font-medium text-ink dark:text-inkDark">
                Option 2: rename your other “{conflict.error.wantedName}”, then “{conflict.currentName}” becomes
                “{conflict.error.wantedName}”
              </p>
              <div className="mt-1 flex items-center gap-2">
                <input value={otherName} onChange={(e) => setOtherName(e.target.value)} className={input} disabled={busy} />
                <Button onClick={() => run(() => conflict.renameOther(otherName.trim()))} disabled={busy || !otherName.trim()}>
                  Rename other {otherWord}
                </Button>
              </div>
            </>
          )}

          {error && <p className="mt-3 text-xs text-red-600 dark:text-red-400">{error}</p>}
          <div className="mt-4 flex justify-end">
            <Button onClick={close} disabled={busy}>
              Cancel (rename nothing)
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
