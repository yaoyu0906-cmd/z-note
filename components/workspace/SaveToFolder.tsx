"use client";

import { useState, type MouseEvent } from "react";
import { MoveDestinationList } from "@/components/workspace/MoveDestinationList";
import { Menu, useMenu } from "@/components/ui";
import { saveBrowserNoteToCloud, saveBrowserNoteToFolder } from "@/lib/saveToFolder";
import { someCloudGroup } from "@/lib/cloudCreate";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useUIStore } from "@/lib/store/useUIStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";

/**
 * "Save to a folder" for files kept in this browser. No folder open: asks
 * for one first. One plain folder: goes straight in. Otherwise shows the
 * folders to pick from (render `element` for that list).
 */
export function useSaveBrowserNotes() {
  const { menu, close, openFrom } = useMenu<string[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(ids: string[], save: (id: string) => Promise<string | null>) {
    setBusy(true);
    setError(null);
    let failed = 0;
    try {
      // One at a time: two files with the same name must see each other.
      for (const id of ids) if (!(await save(id).catch(() => null))) failed++;
    } finally {
      setBusy(false);
    }
    if (failed) setError(ids.length === 1 ? "Couldn't save it. It's still in this browser." : `Couldn't save ${failed} of ${ids.length}. They're still in this browser.`);
  }

  async function toFolder(e: MouseEvent, ids: string[]) {
    const open = useWorkspaceStore.getState().workspaces;
    if (open.length > 1 || open[0]?.folderTree?.children.some((c) => c.kind === "folder")) {
      openFrom(e, ids);
      return;
    }
    if (open.length === 0 && !(await useWorkspaceStore.getState().connectWorkspace())) return;
    const { workspaces, activeWorkspaceId } = useWorkspaceStore.getState();
    const target = activeWorkspaceId ?? workspaces[0]?.id;
    if (target) await run(ids, (id) => saveBrowserNoteToFolder(id, target, ""));
  }

  async function toCloud(ids: string[]) {
    const userId = useAuthStore.getState().user?.id;
    if (!userId) return;
    let group: string | null = null;
    await run(ids, async (id) => {
      group ??= await someCloudGroup(userId);
      return saveBrowserNoteToCloud(id, group, "");
    });
    // It left the Local tab: show where it went.
    useUIStore.getState().setSidebarTab("cloud");
  }

  const element = menu && (
    <Menu position={menu} onClose={close} className="w-60">
      <p className="px-3 pb-1 text-xs text-graphite dark:text-graphiteDark">Save to</p>
      <MoveDestinationList
        onSelect={(workspaceId, folderPath) => {
          close();
          void run(menu.data, (id) => saveBrowserNoteToFolder(id, workspaceId, folderPath));
        }}
      />
    </Menu>
  );
  return { toFolder, toCloud, busy, error, element };
}
