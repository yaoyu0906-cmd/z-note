"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Ellipsis, Folder, FolderOpen, Plus } from "lucide-react";
import { Fold, useMenu } from "@/components/ui";
import { CloudContextMenu } from "@/components/workspace/CloudContextMenu";
import { CloudFolderContextMenu } from "@/components/workspace/CloudFolderContextMenu";
import { FILE_ICON } from "@/components/workspace/fileTypes";
import { NewFolderRow, RowAction, TreeHint, TreeRow } from "@/components/workspace/TreeRow";
import { cloudFolders, newCloudFolder } from "@/lib/cloudCreate";
import { useCloudListEvents } from "@/lib/cloudListEvents";
import { findLocalLink } from "@/lib/cloudLocal";
import { followCloudMove } from "@/lib/cloudMoveTabs";
import { buildCloudNoteId, parseCloudNoteId } from "@/lib/cloudNote";
import type { NoteFileType } from "@/lib/fs/fileSystemAccess";
import type { NewFilePlace } from "@/lib/newFilePlace";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { cloudGroupLabel, useCloudWorkspaceStore } from "@/lib/store/useCloudWorkspaceStore";
import { useSyncStore } from "@/lib/store/useSyncStore";
import { useUIStore } from "@/lib/store/useUIStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { CloudNameTakenError, fetchAllCloudEntries, moveCloudEntry, type CloudEntry } from "@/lib/sync";
import { noteHref, useActiveNoteId } from "@/lib/useOpenNote";

type Entry = CloudEntry & { workspaceName: string };

interface CloudNode {
  name: string;
  path: string;
  isFolder: boolean;
  fileType: NoteFileType | null;
  children: CloudNode[];
}

interface DragPayload {
  workspaceName: string;
  path: string;
  isFolder: boolean;
}

const DRAG_MIME = "application/x-znote-cloud-item";

function buildTree(entries: CloudEntry[]): CloudNode[] {
  const root: CloudNode = { name: "", path: "", isFolder: true, fileType: null, children: [] };
  const byPath = new Map<string, CloudNode>([["", root]]);

  for (const entry of entries) {
    const segments = entry.path.split("/");
    let acc = "";
    let parent = root;
    for (let i = 0; i < segments.length; i++) {
      acc = acc ? `${acc}/${segments[i]}` : segments[i];
      const isLast = i === segments.length - 1;
      let node = byPath.get(acc);
      if (!node) {
        node = { name: segments[i], path: acc, isFolder: isLast ? entry.isFolder : true, fileType: isLast ? entry.fileType : null, children: [] };
        byPath.set(acc, node);
        parent.children.push(node);
      } else if (isLast) {
        node.isFolder = entry.isFolder;
        node.fileType = entry.fileType;
      }
      parent = node;
    }
  }
  return root.children;
}

/** Open/closed state is per group AND path: two groups can both contain a
 *  folder called "test", and opening one mustn't open the other. Groups
 *  start open, everything else closed. */
const openKey = (group: string, path: string) => `${group}\u0000${path}`;

const withoutExtension = (name: string) => name.replace(/\.[^.]+$/, "") || name;

/**
 * The Cloud tab. It stays in the page while another tab shows (`hidden`):
 * "Move to…", the Trash and the New file window use the list it loads.
 */
export function CloudSection({ hidden, place }: { hidden: boolean; place: NewFilePlace }) {
  const router = useRouter();
  const pathname = usePathname();
  const activeId = useActiveNoteId();
  const signedIn = useAuthStore((s) => s.status === "signed-in");
  const userId = useAuthStore((s) => s.user?.id);
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const notes = useWorkspaceStore((s) => s.notes);
  const cloudNames = useCloudWorkspaceStore((s) => s.names);
  const namingIn = useUIStore((s) => s.namingFolderIn);
  const { openNewFileDialog, rememberPlace, setNamingFolderIn } = useUIStore.getState();

  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const [dropKey, setDropKey] = useState<string | null>(null);
  const { menu, close, openAt, openFrom } = useMenu<{ group: string; node: CloudNode; hasLocalCopy: boolean }>();

  function refresh() {
    if (!userId) return;
    fetchAllCloudEntries(userId)
      .then((list) => {
        setEntries(list);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }

  useEffect(() => {
    if (signedIn && userId) void useCloudWorkspaceStore.getState().loadNames();
    else setEntries(null);
  }, [signedIn, userId]);

  // Reload the list on sign-in and whenever what's synced changes. Those
  // changes come in bursts after a page load (one per open folder), so
  // they're collected into one request instead of one each.
  const syncedEntries = useSyncStore((s) => s.syncedEntries);
  const cloudListVersion = useCloudListEvents((s) => s.version);
  useEffect(() => {
    if (!signedIn || !userId) return;
    const timer = setTimeout(refresh, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, userId, syncedEntries, cloudListVersion]);

  const groups = useMemo(() => {
    const byGroup = new Map<string, Entry[]>();
    for (const entry of entries ?? []) {
      const list = byGroup.get(entry.workspaceName);
      if (list) list.push(entry);
      else byGroup.set(entry.workspaceName, [entry]);
    }
    return [...byGroup].map(([key, list]) => ({ key, children: buildTree(list) }));
  }, [entries]);

  // Shown names; same-named groups (e.g. two folders called "Notes") get a
  // counter so they can be told apart.
  const labels: Record<string, string> = {};
  const seen = new Map<string, number>();
  for (const { key } of groups) {
    const base = cloudGroupLabel(cloudNames, workspaces, key);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    labels[key] = n === 1 ? base : `${base} (${n})`;
  }
  // Shared so every other list names the groups the same way.
  const labelsKey = JSON.stringify(labels);
  useEffect(() => {
    useCloudWorkspaceStore.getState().setShownLabels(JSON.parse(labelsKey));
  }, [labelsKey]);
  useEffect(() => {
    useCloudWorkspaceStore.setState({ groupFolders: entries && cloudFolders(entries) });
  }, [entries]);

  const isOpen = (group: string, path: string) => opened[openKey(group, path)] ?? path === "";
  const setOpen = (group: string, path: string, open: boolean) => setOpened((o) => ({ ...o, [openKey(group, path)]: open }));
  function reveal(group: string, path: string) {
    const parts = path ? path.split("/") : [];
    for (let i = 0; i <= parts.length; i++) setOpen(group, parts.slice(0, i).join("/"), true);
  }

  // Opening a cloud file (from anywhere) shows it in the list, and new
  // cloud files go next to it.
  useEffect(() => {
    const at = activeId ? parseCloudNoteId(activeId) : null;
    if (!at) return;
    const folder = at.path.includes("/") ? at.path.slice(0, at.path.lastIndexOf("/")) : "";
    reveal(at.workspaceName, folder);
    rememberPlace({ kind: "cloud", group: at.workspaceName, folderPath: folder });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  if (!signedIn) return null;

  const here = (group: string, folderPath: string): NewFilePlace => ({ kind: "cloud", group, folderPath });
  function nameFolderIn(group: string, path: string) {
    reveal(group, path);
    setNamingFolderIn(here(group, path));
  }

  function newFolderRow(group: string | null, path: string, depth: number) {
    if (namingIn?.kind !== "cloud" || namingIn.group !== group || namingIn.folderPath !== path) return null;
    return (
      <NewFolderRow
        depth={depth}
        onCancel={() => setNamingFolderIn(null)}
        onSubmit={async (name) => {
          setNamingFolderIn(null);
          setError(null);
          try {
            await newCloudFolder(group, path, name);
            if (group) rememberPlace(here(group, path ? `${path}/${name}` : name));
          } catch (err) {
            setError("Couldn't make the folder. Try again.");
            console.error("Cloud folder create failed.", err);
          }
        }}
      />
    );
  }

  async function handleDrop(group: string, folderPath: string, payload: DragPayload) {
    if (payload.workspaceName !== group || payload.path === folderPath) return;
    if (payload.isFolder && folderPath.startsWith(`${payload.path}/`)) return;
    const name = payload.path.split("/").pop()!;
    const newPath = folderPath ? `${folderPath}/${name}` : name;
    if (newPath === payload.path || !userId) return;
    setError(null);
    // Moving only the cloud copy of something that syncs with this computer
    // would split them apart (the next save re-uploads the old place).
    // Same rule as Move to… in the menus: only when there IS a copy here.
    const link = findLocalLink(group, payload.path);
    if (link?.synced && (payload.isFolder ? link.folderExists : !!link.note)) {
      setError("This syncs with your computer. Move it in your local folder instead; the cloud follows.");
      return;
    }
    try {
      await moveCloudEntry(userId, group, payload.path, newPath, payload.isFolder);
      // Open notes that moved follow (the page too), or their next save
      // would bring the old name back.
      followCloudMove(group, payload.path, group, newPath, payload.isFolder, pathname ?? "", router.replace);
      refresh();
    } catch (err) {
      setError(err instanceof CloudNameTakenError ? err.message : "Couldn't move it. Try again.");
      if (!(err instanceof CloudNameTakenError)) console.error("Cloud move failed.", err);
    }
  }

  const draggable = (group: string, node: CloudNode) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.stopPropagation();
      const payload: DragPayload = { workspaceName: group, path: node.path, isFolder: node.isFolder };
      e.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload));
      e.dataTransfer.effectAllowed = "move";
    },
  });

  function folderRow(group: string, node: CloudNode, depth: number) {
    const isRoot = node.path === "";
    const open = isOpen(group, node.path);
    const key = openKey(group, node.path);
    const data = { group, node, hasLocalCopy: false };
    return (
      <div key={key}>
        <TreeRow
          depth={depth}
          kind={isRoot ? "root" : "item"}
          label={node.name}
          icon={isRoot ? undefined : open ? FolderOpen : Folder}
          open={open}
          target={place.kind === "cloud" && place.group === group && place.folderPath === node.path}
          held={!!menu && menu.data.group === group && menu.data.node.path === node.path}
          dropping={dropKey === key}
          onPress={() => {
            setOpen(group, node.path, !open);
            rememberPlace(here(group, node.path));
          }}
          {...(isRoot ? {} : draggable(group, node))}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
            e.preventDefault();
            if (dropKey !== key) setDropKey(key);
          }}
          onDragLeave={() => setDropKey(null)}
          onDrop={(e) => {
            e.preventDefault();
            setDropKey(null);
            const raw = e.dataTransfer.getData(DRAG_MIME);
            if (raw) void handleDrop(group, node.path, JSON.parse(raw) as DragPayload);
          }}
          onContextMenu={(e) => openAt(e, data)}
          actions={
            <>
              <RowAction label="New file here" icon={Plus} onClick={() => openNewFileDialog(here(group, node.path))} />
              <RowAction label="More" icon={Ellipsis} onClick={(e) => openFrom(e, data)} />
            </>
          }
        />
        <Fold open={open}>
          {newFolderRow(group, node.path, depth + 1)}
          {node.children.map((child) => (child.isFolder ? folderRow(group, child, depth + 1) : fileRow(group, child, depth + 1)))}
          {node.children.length === 0 && <TreeHint depth={depth + 1}>Empty</TreeHint>}
        </Fold>
      </div>
    );
  }

  function fileRow(group: string, node: CloudNode, depth: number) {
    // A copy on this computer opens instead: it's the one that saves to both.
    const localId = workspaces.find((w) => w.cloudKey === group)?.id;
    const localNote = localId ? notes.find((n) => n.workspaceId === localId && n.path === node.path) : undefined;
    const id = localNote?.id ?? buildCloudNoteId(group, node.path);
    const data = { group, node, hasLocalCopy: !!localNote };
    return (
      <TreeRow
        key={node.path}
        depth={depth}
        label={withoutExtension(node.name)}
        icon={FILE_ICON[node.fileType ?? "md"]}
        active={activeId === id}
        held={!!menu && menu.data.group === group && menu.data.node.path === node.path}
        onPress={() => router.push(noteHref(id, node.fileType))}
        {...draggable(group, node)}
        onContextMenu={(e) => openAt(e, data)}
        actions={<RowAction label="More" icon={Ellipsis} onClick={(e) => openFrom(e, data)} />}
      />
    );
  }

  return (
    <div hidden={hidden}>
      {error && (
        <button type="button" onClick={() => setError(null)} data-tip="Dismiss" className="w-full px-2 py-1 text-left text-xs text-red-600 dark:text-red-400">
          {error}
        </button>
      )}
      {newFolderRow(null, "", 0)}
      {entries === null && !failed && <TreeHint depth={0}>Loading…</TreeHint>}
      {failed && (
        <div className="px-2 py-1 text-[13px] text-graphite dark:text-graphiteDark">
          <p>Couldn&apos;t load your cloud files.</p>
          <button type="button" onClick={refresh} className="text-accent hover:underline dark:text-accentDark">
            Try again
          </button>
        </div>
      )}
      {entries !== null && groups.length === 0 && !namingIn && (
        <p className="px-2 py-1 text-[13px] text-graphite dark:text-graphiteDark">
          Nothing in the cloud yet. New files you make in this tab are saved to your account.
        </p>
      )}
      {groups.map(({ key, children }) =>
        folderRow(key, { name: labels[key], path: "", isFolder: true, fileType: null, children }, 0)
      )}

      {menu && !menu.data.node.isFolder && (
        <CloudContextMenu
          workspaceName={menu.data.group}
          path={menu.data.node.path}
          name={menu.data.node.name}
          hasLocalCopy={menu.data.hasLocalCopy}
          position={menu}
          onClose={close}
          onChanged={refresh}
        />
      )}
      {menu && menu.data.node.isFolder && (
        <CloudFolderContextMenu
          workspaceName={menu.data.group}
          path={menu.data.node.path}
          name={menu.data.node.name}
          isRoot={menu.data.node.path === ""}
          linkedFolderName={menu.data.node.path === "" ? workspaces.find((w) => w.cloudKey === menu.data.group)?.name ?? null : null}
          position={menu}
          onClose={close}
          onChanged={refresh}
          onNewFile={(parentPath) => openNewFileDialog(here(menu.data.group, parentPath))}
          onNewFolder={(parentPath) => nameFolderIn(menu.data.group, parentPath)}
        />
      )}
    </div>
  );
}
