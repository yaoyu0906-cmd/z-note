"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  ChevronRight,
  Eye,
  File,
  FileText,
  Folder,
  FolderOpen,
  LayoutGrid,
  NotebookText,
  RefreshCw,
  Settings2,
  Users,
} from "lucide-react";
import { IconButton } from "@/components/ui";
import { PinMenu } from "@/components/layout/PinMenu";
import type { PinnedItem } from "@/lib/store/useCloudPinsStore";
import { Avatar } from "@/components/collab/Avatar";
import { ShareDialog } from "@/components/collab/ShareDialog";
import { usePeerColor } from "@/components/collab/PresenceBar";
import { collabApi, type FolderEntry, type SharedByMeItem, type SharedWithMeItem } from "@/lib/collab/api";
import { basename, buildCollabNoteId } from "@/lib/collab/ids";
import { buildCloudNoteId } from "@/lib/cloudNote";
import type { ShareTarget } from "@/lib/collab/shareTarget";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useCloudWorkspaceStore, cloudGroupLabel } from "@/lib/store/useCloudWorkspaceStore";
import type { NoteFileType } from "@/lib/fs/fileSystemAccess";

const TYPE_ICON: Record<NoteFileType, typeof FileText> = {
  md: FileText,
  txt: File,
  note: NotebookText,
  canvas: LayoutGrid,
};

function routeFor(fileType: NoteFileType | null, id: string) {
  return `${fileType === "canvas" ? "/canvas" : "/note"}/${encodeURIComponent(id)}`;
}

const rowClass =
  "w-full flex items-center gap-1.5 py-1 pr-2 text-sm text-left hover:bg-accentSoft dark:hover:bg-accentSoftDark group";

/** A shared file as a Favorites entry. */
function pinFor(fileId: string, path: string, fileType: NoteFileType | null): PinnedItem {
  return { id: buildCollabNoteId(fileId), title: basename(path).replace(/\.[^./]+$/, ""), type: fileType ?? "md" };
}

/** Right-click → Add to Favorites, for a shared file row. */
function usePinMenu() {
  const [menu, setMenu] = useState<{ item: PinnedItem; x: number; y: number } | null>(null);
  return {
    open: (e: React.MouseEvent, item: PinnedItem) => {
      e.preventDefault();
      setMenu({ item, x: e.clientX, y: e.clientY });
    },
    element: menu && <PinMenu item={menu.item} position={{ x: menu.x, y: menu.y }} onClose={() => setMenu(null)} />,
  };
}

interface TreeNode {
  name: string;
  entry: FolderEntry | null;
  children: TreeNode[];
}

function buildTree(folderPath: string, entries: FolderEntry[]): TreeNode[] {
  const root: TreeNode = { name: "", entry: null, children: [] };
  const byPath = new Map<string, TreeNode>([["", root]]);
  for (const entry of entries) {
    const rel = entry.path.slice(folderPath.length + 1);
    const parts = rel.split("/");
    let acc = "";
    let parent = root;
    parts.forEach((part, i) => {
      acc = acc ? `${acc}/${part}` : part;
      let node = byPath.get(acc);
      if (!node) {
        node = { name: part, entry: null, children: [] };
        byPath.set(acc, node);
        parent.children.push(node);
      }
      if (i === parts.length - 1) node.entry = entry;
      parent = node;
    });
  }
  return root.children;
}

function FolderChildren({ nodes, depth }: { nodes: TreeNode[]; depth: number }) {
  const router = useRouter();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const pinMenu = usePinMenu();
  return (
    <>
      {pinMenu.element}
      {nodes.map((node) => {
        const isFolder = node.entry ? node.entry.is_folder : true;
        const key = node.entry?.id ?? `${depth}:${node.name}`;
        if (isFolder) {
          const isOpen = open[key] ?? false;
          return (
            <div key={key}>
              <button className={rowClass} style={{ paddingLeft: 8 + depth * 12 }} onClick={() => setOpen((o) => ({ ...o, [key]: !isOpen }))}>
                {isOpen ? <ChevronDown size={12} className="shrink-0" /> : <ChevronRight size={12} className="shrink-0" />}
                {isOpen ? <FolderOpen size={14} className="text-graphite dark:text-graphiteDark shrink-0" /> : <Folder size={14} className="text-graphite dark:text-graphiteDark shrink-0" />}
                <span className="truncate text-ink dark:text-inkDark">{node.name}</span>
              </button>
              {isOpen && <FolderChildren nodes={node.children} depth={depth + 1} />}
            </div>
          );
        }
        const Icon = node.entry?.file_type ? TYPE_ICON[node.entry.file_type] : FileText;
        return (
          <button
            key={key}
            className={rowClass}
            style={{ paddingLeft: 20 + depth * 12 }}
            onClick={() => node.entry && router.push(routeFor(node.entry.file_type, buildCollabNoteId(node.entry.id)))}
            onContextMenu={(e) => node.entry && pinMenu.open(e, pinFor(node.entry.id, node.entry.path, node.entry.file_type))}
          >
            <Icon size={14} className="text-graphite dark:text-graphiteDark shrink-0" />
            <span className="truncate text-ink dark:text-inkDark">{node.name}</span>
          </button>
        );
      })}
    </>
  );
}

function SharedWithMeRow({ item }: { item: SharedWithMeItem }) {
  const router = useRouter();
  const colorFor = usePeerColor();
  const [open, setOpen] = useState(false);
  const [children, setChildren] = useState<FolderEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const pinMenu = usePinMenu();
  const owner = (
    <span title={`Shared by ${item.owner.display_name}`} className="shrink-0">
      <Avatar name={item.owner.display_name} avatarUrl={item.owner.avatar_url} color={colorFor(item.owner.user_id, item.owner.color)} size={16} />
    </span>
  );
  const viewOnly = item.permission === "viewer" && (
    <span title="View only" className="shrink-0 text-graphite dark:text-graphiteDark">
      <Eye size={12} />
    </span>
  );

  if (!item.is_folder) {
    const Icon = item.file_type ? TYPE_ICON[item.file_type] : FileText;
    return (
      <>
        <button
          className={rowClass}
          style={{ paddingLeft: 20 }}
          onClick={() => router.push(routeFor(item.file_type, buildCollabNoteId(item.resource_id)))}
          onContextMenu={(e) => pinMenu.open(e, pinFor(item.resource_id, item.path, item.file_type))}
        >
          <Icon size={14} className="text-graphite dark:text-graphiteDark shrink-0" />
          <span className="truncate flex-1 text-ink dark:text-inkDark">{basename(item.path)}</span>
          {viewOnly}
          {owner}
        </button>
        {pinMenu.element}
      </>
    );
  }

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next) {
      try {
        setFailed(false);
        setChildren(await collabApi.listFolder(item.resource_id));
      } catch {
        setFailed(true);
      }
    }
  }

  return (
    <div>
      <button className={rowClass} style={{ paddingLeft: 8 }} onClick={() => void toggle()}>
        {open ? <ChevronDown size={12} className="shrink-0" /> : <ChevronRight size={12} className="shrink-0" />}
        {open ? <FolderOpen size={14} className="text-graphite dark:text-graphiteDark shrink-0" /> : <Folder size={14} className="text-graphite dark:text-graphiteDark shrink-0" />}
        <span className="truncate flex-1 text-ink dark:text-inkDark">{basename(item.path)}</span>
        {viewOnly}
        {owner}
      </button>
      {open && (
        <div>
          {failed && <p className="px-3 py-1 text-xs text-graphite dark:text-graphiteDark">Couldn&apos;t load this folder.</p>}
          {children && children.length === 0 && <p className="pl-8 py-1 text-xs text-graphite dark:text-graphiteDark">Empty folder</p>}
          {children && <FolderChildren nodes={buildTree(item.path, children)} depth={1} />}
        </div>
      )}
    </div>
  );
}

function SharedByMeRow({ item, onManage }: { item: SharedByMeItem; onManage: (target: ShareTarget) => void }) {
  const router = useRouter();
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const notes = useWorkspaceStore((s) => s.notes);
  const cloudNames = useCloudWorkspaceStore((s) => s.names);
  const localNote = useMemo(() => {
    const ws = workspaces.find((w) => w.cloudKey === item.workspace_name);
    return ws ? notes.find((n) => n.workspaceId === ws.id && n.path === item.path) ?? null : null;
  }, [workspaces, notes, item.workspace_name, item.path]);

  const target: ShareTarget = { kind: "resource", resourceId: item.resource_id, name: basename(item.path), isFolder: item.is_folder };
  const Icon = item.is_folder ? Folder : item.file_type ? TYPE_ICON[item.file_type] : FileText;

  function open() {
    if (item.is_folder) {
      onManage(target);
      return;
    }
    // Your original — the local copy if this device has it, otherwise the cloud copy.
    router.push(routeFor(item.file_type, localNote ? localNote.id : buildCloudNoteId(item.workspace_name, item.path)));
  }

  return (
    <div className="relative">
      <button
        className={rowClass}
        style={{ paddingLeft: item.is_folder ? 22 : 20 }}
        onClick={open}
        onContextMenu={(e) => {
          e.preventDefault();
          onManage(target);
        }}
        title={`${cloudGroupLabel(cloudNames, workspaces, item.workspace_name)} / ${item.path}`}
      >
        <Icon size={14} className="text-graphite dark:text-graphiteDark shrink-0" />
        <span className="truncate flex-1 text-ink dark:text-inkDark">{basename(item.path)}</span>
        <span className="flex items-center gap-0.5 text-[11px] text-graphite dark:text-graphiteDark shrink-0 group-hover:hidden">
          <Users size={11} />
          {item.collaborator_count}
        </span>
        <span
          role="button"
          title="Manage sharing"
          onClick={(e) => {
            e.stopPropagation();
            onManage(target);
          }}
          className="hidden group-hover:inline-flex shrink-0 text-graphite dark:text-graphiteDark hover:text-ink dark:hover:text-inkDark"
        >
          <Settings2 size={12} />
        </span>
      </button>
    </div>
  );
}

/** The sidebar's Shared section: things shared with you, and things you share. */
export function SharedSection() {
  const status = useAuthStore((s) => s.status);
  const available = useCollabStore((s) => s.available);
  const loading = useCollabStore((s) => s.loading);
  const withMe = useCollabStore((s) => s.sharedWithMe);
  const byMe = useCollabStore((s) => s.sharedByMe);
  const refresh = useCollabStore((s) => s.refresh);
  const [managing, setManaging] = useState<ShareTarget | null>(null);

  if (status !== "signed-in") return null;

  return (
    <div className="px-3 mb-4">
      <div className="flex items-center justify-between mb-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-graphite dark:text-graphiteDark flex items-center gap-1.5">
          <Users size={12} />
          Shared
        </p>
        <IconButton label="Refresh shared items" onClick={() => void refresh()}>
          <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
        </IconButton>
      </div>
      <div className="border border-line dark:border-lineDark rounded-md overflow-hidden py-1">
        {available === false ? (
          <p className="px-3 py-2 text-xs text-graphite dark:text-graphiteDark">
            Sharing isn&apos;t set up on this server yet.
          </p>
        ) : withMe.length === 0 && byMe.length === 0 ? (
          <p className="px-3 py-2 text-xs text-graphite dark:text-graphiteDark">
            Nothing shared yet. Use the Share icon in a note, or right-click a note or folder.
          </p>
        ) : (
          <>
            {withMe.length > 0 && (
              <>
                <p className="px-3 pt-1 pb-0.5 text-[10px] uppercase tracking-wide text-graphite dark:text-graphiteDark">With me</p>
                {withMe.map((item) => (
                  <SharedWithMeRow key={item.resource_id} item={item} />
                ))}
              </>
            )}
            {byMe.length > 0 && (
              <>
                <p className="px-3 pt-1.5 pb-0.5 text-[10px] uppercase tracking-wide text-graphite dark:text-graphiteDark">By me</p>
                {byMe.map((item) => (
                  <SharedByMeRow key={item.resource_id} item={item} onManage={setManaging} />
                ))}
              </>
            )}
          </>
        )}
      </div>
      {managing && <ShareDialog open onClose={() => setManaging(null)} target={managing} />}
    </div>
  );
}
