"use client";

import { useEffect, useState, type KeyboardEvent, type MouseEvent } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Cloud, Folder, Monitor, PanelLeft, Settings, Star, Trash2, Users, X, type LucideIcon } from "lucide-react";
import { SharedSection } from "@/components/collab/SharedSection";
import { NewFileControls } from "@/components/layout/NewFileControls";
import { PinMenu } from "@/components/layout/PinMenu";
import { Fold, IconButton, useMenu } from "@/components/ui";
import { BrowserFiles } from "@/components/workspace/BrowserFiles";
import { CloudSection } from "@/components/workspace/CloudSection";
import { FileContextMenu } from "@/components/workspace/FileContextMenu";
import { FileRow } from "@/components/workspace/FileRow";
import { FileTree } from "@/components/workspace/FileTree";
import { TagSection } from "@/components/workspace/TagSection";
import { TrashDialog } from "@/components/workspace/TrashDialog";
import { TreeRow } from "@/components/workspace/TreeRow";
import { isBrowserNote } from "@/lib/fs/browserNotes";
import { pathDirname } from "@/lib/fs/fileSystemAccess";
import { useShortcutKeys } from "@/lib/keyboard/useShortcutKeys";
import type { SidebarTab } from "@/lib/newFilePlace";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { pinnedNote, useCloudPinsStore } from "@/lib/store/useCloudPinsStore";
import { useUIStore } from "@/lib/store/useUIStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import type { Note } from "@/lib/types/note";
import { useFolderSupport } from "@/lib/useFolderSupport";
import { useNewFilePlace } from "@/lib/useNewFilePlace";
import { useActiveNoteId } from "@/lib/useOpenNote";
import { useRememberedOpen } from "@/lib/useRememberedOpen";

const TABS: { id: SidebarTab; label: string; icon: LucideIcon }[] = [
  { id: "local", label: "Local", icon: Monitor },
  { id: "cloud", label: "Cloud", icon: Cloud },
  { id: "shared", label: "Shared", icon: Users },
];

/** Cloud files and notes shared with you (not files in an open folder). */
function isAccountNote(id: string): boolean {
  return id.startsWith("cloud::") || id.startsWith("collab::");
}

export function Sidebar() {
  const collapsed = useUIStore((s) => s.sidebarCollapsed);
  const pathname = usePathname();
  const [trashOpen, setTrashOpen] = useState(false);

  // Cloud and shared notes in Favorites / Recent belong to the signed-in account.
  const authStatus = useAuthStore((s) => s.status);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  useEffect(() => {
    if (authStatus !== "loading") useCloudPinsStore.getState().load(authStatus === "signed-in" ? userId : null);
  }, [authStatus, userId]);
  const signedIn = authStatus === "signed-in";

  // Cloud and Shared need an account.
  const wantedTab = useUIStore((s) => s.sidebarTab);
  const tab = signedIn ? wantedTab : "local";
  const { place, label } = useNewFilePlace();

  // Opening a note (from anywhere) shows it in the list, and new files go
  // next to it.
  const activeId = useActiveNoteId();
  const activeWorkspaceId = useWorkspaceStore((s) => s.notes.find((n) => n.id === activeId)?.workspaceId);
  const activeFolder = useWorkspaceStore((s) => pathDirname(s.notes.find((n) => n.id === activeId)?.path ?? ""));
  useEffect(() => {
    if (!activeWorkspaceId) return;
    useWorkspaceStore.getState().revealFolder(activeWorkspaceId, activeFolder);
    useUIStore.getState().rememberPlace({ kind: "local", workspaceId: activeWorkspaceId, folderPath: activeFolder });
  }, [activeId, activeWorkspaceId, activeFolder]);

  const footer =
    "flex h-[30px] flex-1 items-center gap-2 rounded-[5px] px-2 text-sm transition-colors hover:bg-accentSoft hover:text-ink dark:hover:bg-accentSoftDark dark:hover:text-inkDark";
  const onSettings = pathname?.startsWith("/settings");

  // Closed means hidden, not gone: the Cloud list keeps loading for the
  // Trash, "Move to…" and the New file window.
  return (
    <aside
      hidden={collapsed}
      aria-label="Files"
      className={`${collapsed ? "" : "flex"} w-60 shrink-0 flex-col border-r border-line bg-white dark:border-lineDark dark:bg-surfaceDark`}
    >
      <div className="px-2 pt-3">
        <NewFileControls place={place} label={label} tab={tab} />
        {signedIn && <Tabs tab={tab} />}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 pt-2 zn-scroll">
        {tab === "local" && <LocalTab place={place} signedIn={signedIn} />}
        <CloudSection hidden={tab !== "cloud"} place={place} />
        {tab === "shared" && <SharedSection />}
      </div>

      <div className="flex gap-1 border-t border-line px-2 py-1.5 dark:border-lineDark">
        <button type="button" onClick={() => setTrashOpen(true)} className={`${footer} text-graphite dark:text-graphiteDark`}>
          <Trash2 size={15} className="shrink-0" />
          Trash
        </button>
        <Link
          href="/settings"
          aria-current={onSettings ? "page" : undefined}
          className={`${footer} ${
            onSettings ? "bg-accentSoft text-accent dark:bg-accentSoftDark dark:text-accentDark" : "text-graphite dark:text-graphiteDark"
          }`}
        >
          <Settings size={15} className="shrink-0" />
          Settings
        </Link>
      </div>

      <TrashDialog open={trashOpen} onClose={() => setTrashOpen(false)} />
    </aside>
  );
}

function Tabs({ tab }: { tab: SidebarTab }) {
  const setSidebarTab = useUIStore((s) => s.setSidebarTab);

  function arrows(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const step = e.key === "ArrowRight" ? 1 : TABS.length - 1;
    const next = (TABS.findIndex((t) => t.id === tab) + step) % TABS.length;
    setSidebarTab(TABS[next].id);
    (e.currentTarget.children[next] as HTMLElement).focus();
  }

  return (
    <div role="tablist" aria-label="Files" onKeyDown={arrows} className="mt-1 flex border-b border-line dark:border-lineDark">
      {TABS.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={tab === id}
          tabIndex={tab === id ? 0 : -1}
          onClick={() => setSidebarTab(id)}
          className={`-mb-px flex h-8 flex-1 items-center justify-center gap-1.5 border-b-2 text-[13px] outline-none transition-colors focus-visible:bg-accentSoft dark:focus-visible:bg-accentSoftDark ${
            tab === id
              ? "border-accent text-accent dark:border-accentDark dark:text-accentDark"
              : "border-transparent text-graphite hover:text-ink dark:text-graphiteDark dark:hover:text-inkDark"
          }`}
        >
          <Icon size={14} className="shrink-0" />
          {label}
        </button>
      ))}
    </div>
  );
}

function LocalTab({ place, signedIn }: { place: ReturnType<typeof useNewFilePlace>["place"]; signedIn: boolean }) {
  const notes = useWorkspaceStore((s) => s.notes);
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const restoring = useWorkspaceStore((s) => s.restoring);
  const tags = useWorkspaceStore((s) => s.tags);
  const activeTagFilter = useWorkspaceStore((s) => s.activeTagFilter);
  const pinned = useCloudPinsStore((s) => s.favorites);
  const canOpenFolders = useFolderSupport();
  const [favoritesOpen, toggleFavorites] = useRememberedOpen("favorites");
  // The same note can be in Favorites and in its folder: `list` tells which
  // of the two has its menu open.
  const { menu, close, openAt, openFrom } = useMenu<{ list: string; note: Note }>();

  const favorites = [...notes.filter((n) => n.isFavorite), ...(signedIn ? pinned.map(pinnedNote) : [])];
  const favoriteFolders = workspaces.flatMap((w) => w.favoriteFolders.map((path) => ({ workspace: w, path })));
  const tag = tags.find((t) => t.id === activeTagFilter);

  const row = (list: string, note: Note, depth: number) => (
    <FileRow
      key={note.id}
      note={note}
      depth={depth}
      held={menu?.data.list === list && menu.data.note.id === note.id}
      onMenu={{
        at: (e: MouseEvent, n: Note) => openAt(e, { list, note: n }),
        from: (e: MouseEvent, n: Note) => openFrom(e, { list, note: n }),
      }}
    />
  );

  return (
    <>
      {(favorites.length > 0 || favoriteFolders.length > 0) && (
        <div className="mb-2 border-b border-line pb-2 dark:border-lineDark">
          <TreeRow depth={0} kind="section" icon={Star} label="Favorites" open={favoritesOpen} onPress={toggleFavorites} />
          <Fold open={favoritesOpen}>
            {favoriteFolders.map(({ workspace, path }) => (
              <TreeRow
                key={`${workspace.id}::${path}`}
                depth={1}
                icon={Folder}
                label={path.split("/").pop() ?? path}
                tip={[workspace.name, ...path.split("/")].join(" / ")}
                onPress={() => {
                  useWorkspaceStore.getState().setActiveTagFilter(null);
                  useWorkspaceStore.getState().revealFolder(workspace.id, path);
                  useUIStore.getState().rememberPlace({ kind: "local", workspaceId: workspace.id, folderPath: path });
                }}
              />
            ))}
            {favorites.map((n) => row("favorites", n, 1))}
          </Fold>
        </div>
      )}

      {tag ? (
        <div>
          <div className="flex h-7 items-center gap-1.5 pl-2 pr-1 text-sm font-semibold text-ink dark:text-inkDark">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />
            <span className="min-w-0 flex-1 truncate">{tag.label}</span>
            <button
              type="button"
              aria-label="Show all files"
              data-tip="Show all files"
              onClick={() => useWorkspaceStore.getState().setActiveTagFilter(null)}
              className="flex h-[22px] w-[22px] items-center justify-center rounded text-graphite hover:bg-accentSoft hover:text-ink dark:text-graphiteDark dark:hover:bg-accentSoftDark dark:hover:text-inkDark"
            >
              <X size={14} />
            </button>
          </div>
          {notes.filter((n) => n.tagIds.includes(tag.id)).map((n) => row("tag", n, 0))}
          {!notes.some((n) => n.tagIds.includes(tag.id)) && (
            <p className="px-2 py-1 text-[13px] text-graphite dark:text-graphiteDark">No files have this tag.</p>
          )}
        </div>
      ) : (
        <div className="space-y-1">
          {workspaces.map((w) => (
            <FileTree key={w.id} workspaceId={w.id} place={place} />
          ))}
          <BrowserFiles />
          {workspaces.length === 0 && !restoring && !notes.some(isBrowserNote) && (
            <div className="px-2 py-1 text-[13px] text-graphite dark:text-graphiteDark">
              <p>No folder open.</p>
              {canOpenFolders && (
                <button
                  type="button"
                  onClick={() => void useWorkspaceStore.getState().connectWorkspace()}
                  className="mt-0.5 text-accent hover:underline dark:text-accentDark"
                >
                  Open a folder
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <TagSection />

      {menu && isAccountNote(menu.data.note.id) && (
        <PinMenu item={{ id: menu.data.note.id, title: menu.data.note.title, type: menu.data.note.type }} position={menu} onClose={close} />
      )}
      {menu && !isAccountNote(menu.data.note.id) && <FileContextMenu note={menu.data.note} position={menu} onClose={close} />}
    </>
  );
}

export function SidebarToggle() {
  const collapsed = useUIStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useUIStore((s) => s.toggleSidebar);
  const keys = useShortcutKeys("toggle-sidebar");
  return (
    <IconButton label={collapsed ? "Show sidebar" : "Hide sidebar"} shortcut={keys} onClick={toggleSidebar}>
      <PanelLeft size={16} />
    </IconButton>
  );
}
