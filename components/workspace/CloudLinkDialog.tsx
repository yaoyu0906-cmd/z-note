"use client";

import { useState } from "react";
import { Cloud } from "lucide-react";
import { Button, Dialog } from "@/components/ui";
import { useCloudWorkspaceStore } from "@/lib/store/useCloudWorkspaceStore";

/**
 * Asked once per folder: the first time a folder is opened while signed
 * in and the cloud already has files under the same name. "Same folder"
 * keeps syncing into those cloud files (e.g. the same folder on another
 * computer); "Keep separate" gives this folder its own cloud space, so
 * two different folders that share a name never overwrite each other.
 */
export function CloudLinkDialog() {
  const prompt = useCloudWorkspaceStore((s) => s.prompts[0] ?? null);
  const answerPrompt = useCloudWorkspaceStore((s) => s.answerPrompt);
  const [busy, setBusy] = useState(false);

  async function answer(link: boolean) {
    setBusy(true);
    try {
      await answerPrompt(link);
    } finally {
      setBusy(false);
    }
  }

  // No dismissing by Escape/backdrop: this folder can't sync until it's answered.
  return (
    <Dialog label="Same folder as in your cloud?" open={prompt !== null} onClose={() => {}}>
      {prompt && (
        <div className="p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-ink dark:text-inkDark">
            <Cloud size={15} className="shrink-0" />
            Is “{prompt.folderName}” the same folder as your cloud files “{prompt.cloudLabel}”?
          </h2>
          <p className="mt-2 text-sm text-graphite dark:text-graphiteDark">
            Your cloud already has files under this name. If this is the same folder (for example,
            opened on another computer), it keeps syncing with them. If it&apos;s a different folder
            that just has the same name, keep it separate so neither overwrites the other.
          </p>
          <p className="mt-2 text-xs text-graphite dark:text-graphiteDark">
            You&apos;re only asked once for this folder.
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <Button onClick={() => answer(false)} disabled={busy}>
              Keep separate
            </Button>
            <Button variant="primary" onClick={() => answer(true)} disabled={busy}>
              Same folder, link them
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
