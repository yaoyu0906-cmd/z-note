"use client";

import { FolderInput, X } from "lucide-react";
import { Button, IconButton } from "@/components/ui";
import { useSettingsStore } from "@/lib/store/useSettingsStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useFolderSupport } from "@/lib/useFolderSupport";

export function WorkspaceSettings() {
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const { addWorkspace, changeWorkspaceFolder, removeWorkspace } = useWorkspaceStore.getState();
  const autosaveEnabled = useSettingsStore((s) => s.autosaveEnabled);
  const setAutosaveEnabled = useSettingsStore((s) => s.setAutosaveEnabled);
  const canOpenFolders = useFolderSupport();

  return (
    <div className="space-y-6">
      <div>
        <h2 className="mb-2 text-sm font-semibold text-ink dark:text-inkDark">Saving</h2>
        <label className="flex items-center justify-between text-sm">
          <span className="text-ink dark:text-inkDark">Save changes automatically</span>
          <input
            type="checkbox"
            checked={autosaveEnabled}
            onChange={(e) => setAutosaveEnabled(e.target.checked)}
            className="h-4 w-4 accent-accent"
          />
        </label>
      </div>

      <div>
        <h2 className="mb-2 text-sm font-semibold text-ink dark:text-inkDark">Open folders</h2>
        {workspaces.length > 0 && (
          <ul className="mb-3 divide-y divide-line overflow-hidden rounded-md border border-line dark:divide-lineDark dark:border-lineDark">
            {workspaces.map((ws) => (
              <li key={ws.id} className="flex items-center gap-1 py-1.5 pl-3 pr-2">
                <span className="min-w-0 flex-1 truncate text-sm text-ink dark:text-inkDark" data-tip-cut={ws.name}>
                  {ws.name}
                </span>
                <IconButton label="Change folder" onClick={() => void changeWorkspaceFolder(ws.id)}>
                  <FolderInput size={15} />
                </IconButton>
                <IconButton label="Close folder" onClick={() => void removeWorkspace(ws.id)}>
                  <X size={15} />
                </IconButton>
              </li>
            ))}
          </ul>
        )}
        <Button variant="secondary" onClick={() => void addWorkspace()} disabled={!canOpenFolders}>
          <FolderInput size={15} />
          Open a folder
        </Button>
        <p className="mt-2 text-xs text-graphite dark:text-graphiteDark">
          {canOpenFolders ? "Closing a folder leaves its files where they are." : "Opening folders needs Chrome or Edge on a computer."}
        </p>
      </div>
    </div>
  );
}
