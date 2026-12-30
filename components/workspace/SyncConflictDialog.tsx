"use client";

import { useState } from "react";
import { Cloud } from "lucide-react";
import { Button, Dialog } from "@/components/ui";
import { useSyncConflictStore } from "@/lib/useSyncedPullOnOpen";

/**
 * Asked when a synced file was changed both on this computer and in the
 * cloud since they last matched (see lib/useSyncedPullOnOpen.ts). Nothing
 * is overwritten until one is picked.
 */
export function SyncConflictDialog() {
  const conflict = useSyncConflictStore((s) => s.conflicts[0] ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function choose(useCloud: boolean) {
    if (!conflict) return;
    setBusy(true);
    setError(null);
    try {
      await conflict.resolve(useCloud);
      useSyncConflictStore.getState().shift();
    } catch (err) {
      console.error("Couldn't apply the chosen version.", err);
      setError("Couldn't apply that. Try again.");
    } finally {
      setBusy(false);
    }
  }

  // No dismissing by Escape/backdrop: closing without choosing would leave
  // the two copies different with no way to come back to this question.
  return (
    <Dialog label="Changed in two places" open={conflict !== null} onClose={() => {}}>
      {conflict && (
        <div className="p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-ink dark:text-inkDark">
            <Cloud size={15} className="shrink-0" />
            “{conflict.title}” changed in two places
          </h2>
          <p className="mt-2 text-sm text-graphite dark:text-graphiteDark">
            It was edited on this computer and also in the cloud (for example, on another device) since
            they last matched. Pick which version to keep. The other one is replaced.
          </p>
          {error && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</p>}
          <div className="mt-4 flex justify-end gap-2">
            <Button onClick={() => choose(false)} disabled={busy}>
              Keep this computer&apos;s version
            </Button>
            <Button variant="primary" onClick={() => choose(true)} disabled={busy}>
              Use cloud version
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
