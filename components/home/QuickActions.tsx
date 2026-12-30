"use client";

import { FolderInput, Plus } from "lucide-react";
import { Button } from "@/components/ui";
import { useUIStore } from "@/lib/store/useUIStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useFolderSupport } from "@/lib/useFolderSupport";

export function QuickActions() {
  const { addWorkspace, addDefaultWorkspace } = useWorkspaceStore.getState();
  // Not before the folders from last time are back: this would flash.
  const noFolder = useWorkspaceStore((s) => s.workspaces.length === 0 && !s.restoring);
  const openNewFileDialog = useUIStore((s) => s.openNewFileDialog);
  const canOpenFolders = useFolderSupport();

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <Button variant="primary" onClick={() => openNewFileDialog()} className="zn-new group">
          <Plus size={15} className="transition-transform duration-200 ease-out group-hover:rotate-90" />
          New file
        </Button>
        <Button variant="secondary" onClick={() => void addWorkspace()} disabled={!canOpenFolders}>
          <FolderInput size={15} />
          Open a folder
        </Button>
      </div>
      {noFolder && (
        <p className="text-[13px] text-graphite dark:text-graphiteDark">
          {canOpenFolders ? (
            <>
              No folder yet?{" "}
              <button type="button" onClick={() => void addDefaultWorkspace()} className="text-accent hover:underline dark:text-accentDark">
                Make a Z-Note folder on this computer
              </button>
            </>
          ) : (
            "Opening folders needs Chrome or Edge on a computer. Files you make here are kept in this browser."
          )}
        </p>
      )}
    </div>
  );
}
