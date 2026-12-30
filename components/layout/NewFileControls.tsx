"use client";

import { ChevronDown, FolderInput, FolderPlus, Plus, RefreshCw } from "lucide-react";
import { Menu, MenuItem, MenuNote, MenuSeparator, useMenu } from "@/components/ui";
import { PlaceMenu } from "@/components/workspace/PlaceMenu";
import { notifyCloudListChanged } from "@/lib/cloudListEvents";
import type { NewFilePlace, SidebarTab } from "@/lib/newFilePlace";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { useUIStore } from "@/lib/store/useUIStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useFolderSupport } from "@/lib/useFolderSupport";
import { useShortcutKeys } from "@/lib/keyboard/useShortcutKeys";

/** "A / B / C" on one line. When it doesn't fit, the folders before the last
 *  one are cut first: the last one is where the file goes. */
function PlacePath({ label }: { label: string }) {
  const cut = label.lastIndexOf(" / ");
  return (
    <span className="flex min-w-0 font-medium text-ink dark:text-inkDark">
      {cut > 0 && <span className="min-w-0 truncate">{label.slice(0, cut)}</span>}
      {cut > 0 && <span className="shrink-0 whitespace-pre"> / </span>}
      <span className={`shrink-0 truncate ${cut > 0 ? "max-w-[calc(100%-2.75em)]" : "max-w-full"}`}>{cut > 0 ? label.slice(cut + 3) : label}</span>
    </span>
  );
}

/** The New file button, the menu behind its arrow, and the line that says
 *  where new files go (press it to pick another place). */
export function NewFileControls({ place, label, tab }: { place: NewFilePlace; label: string; tab: SidebarTab }) {
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const signedIn = useAuthStore((s) => s.status === "signed-in");
  const canOpenFolders = useFolderSupport();
  const newFileKeys = useShortcutKeys("new-note");
  const more = useMenu();
  const where = useMenu();
  const { openNewFileDialog, setNamingFolderIn, rememberPlace, setSidebarTab } = useUIStore.getState();

  const button =
    "flex h-full items-center transition-colors hover:bg-accent/10 dark:hover:bg-accentDark/10 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent dark:focus-visible:ring-accentDark";

  function refresh() {
    if (tab === "cloud") notifyCloudListChanged();
    else if (tab === "shared") void useCollabStore.getState().refresh();
    else for (const w of workspaces) void useWorkspaceStore.getState().refreshWorkspace(w.id);
  }

  function nameFolder() {
    if (place.kind === "local") useWorkspaceStore.getState().revealFolder(place.workspaceId, place.folderPath);
    if (place.kind !== "browser") setSidebarTab(place.kind);
    setNamingFolderIn(place);
  }

  const run = (action: () => void) => () => {
    more.close();
    action();
  };

  return (
    <div>
      <div className="flex h-8 overflow-hidden rounded-md bg-accentSoft text-sm font-medium text-accent dark:bg-accentSoftDark dark:text-accentDark">
        <button type="button" onClick={() => openNewFileDialog()} data-tip="New file" data-keys={newFileKeys} className={`zn-new group flex-1 gap-1.5 rounded-l-md pl-2 ${button}`}>
          <Plus size={15} className="transition-transform duration-200 ease-out group-hover:rotate-90" />
          New file
        </button>
        <button
          type="button"
          aria-label="More ways to add"
          aria-haspopup="menu"
          data-tip="More ways to add"
          onClick={(e) => more.openFrom(e, null)}
          className={`w-8 justify-center rounded-r-md border-l border-white dark:border-surfaceDark ${button}`}
        >
          <ChevronDown size={14} />
        </button>
      </div>

      {workspaces.length > 0 || signedIn ? (
        <button
          type="button"
          aria-haspopup="menu"
          onClick={(e) => where.openFrom(e, null)}
          data-tip={`New files go to ${label}. Press to change.`}
          className="mt-1 flex h-6 w-full items-center gap-1 rounded px-2 text-left text-xs text-graphite transition-colors hover:bg-accentSoft dark:text-graphiteDark dark:hover:bg-accentSoftDark"
        >
          <span className="shrink-0">{place.kind === "browser" ? "Kept in" : "Adds to"}</span>
          <PlacePath label={label} />
          <ChevronDown size={12} className="shrink-0" />
        </button>
      ) : (
        <p className="mt-1 flex h-6 items-center px-2 text-xs text-graphite dark:text-graphiteDark">Kept in this browser</p>
      )}

      {more.menu && (
        <Menu position={more.menu} onClose={more.close}>
          {place.kind !== "browser" && (
            <MenuItem icon={FolderPlus} onClick={run(nameFolder)}>
              New folder
            </MenuItem>
          )}
          <MenuItem icon={FolderInput} disabled={!canOpenFolders} onClick={run(() => void useWorkspaceStore.getState().addWorkspace())}>
            Open a folder…
          </MenuItem>
          {!canOpenFolders && <MenuNote>Opening folders needs Chrome or Edge on a computer.</MenuNote>}
          {(workspaces.length > 0 || signedIn) && (
            <>
              <MenuSeparator />
              <MenuItem icon={RefreshCw} onClick={run(refresh)}>
                Refresh
              </MenuItem>
            </>
          )}
        </Menu>
      )}
      {where.menu && (
        <PlaceMenu
          place={place}
          position={where.menu}
          onClose={where.close}
          onPick={(next) => {
            rememberPlace(next);
            setSidebarTab(next.kind === "cloud" ? "cloud" : "local");
            if (next.kind === "local") useWorkspaceStore.getState().revealFolder(next.workspaceId, next.folderPath);
          }}
        />
      )}
    </div>
  );
}
