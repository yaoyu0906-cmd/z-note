"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, Folder, FolderOpen, UserPlus, Users } from "lucide-react";
import { Avatar } from "@/components/collab/Avatar";
import { usePeerColor } from "@/components/collab/PresenceBar";
import { ShareDialog } from "@/components/collab/ShareDialog";
import { PinMenu } from "@/components/layout/PinMenu";
import { Fold, useMenu } from "@/components/ui";
import { FILE_ICON } from "@/components/workspace/fileTypes";
import { RowAction, TreeHint, TreeRow } from "@/components/workspace/TreeRow";
import { buildCloudNoteId } from "@/lib/cloudNote";
import { collabApi, type FolderEntry, type SharedByMeItem, type SharedWithMeItem } from "@/lib/collab/api";
import { basename, buildCollabNoteId } from "@/lib/collab/ids";
import type { ShareTarget } from "@/lib/collab/shareTarget";
import type { NoteFileType } from "@/lib/fs/fileSystemAccess";
import type { PinnedItem } from "@/lib/store/useCloudPinsStore";
import { cloudGroupLabel, useCloudWorkspaceStore } from "@/lib/store/useCloudWorkspaceStore";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { noteHref, useActiveNoteId } from "@/lib/useOpenNote";
import { useRememberedOpen } from "@/lib/useRememberedOpen";

const withoutExtension = (name: string) => name.replace(/\.[^./]+$/, "") || name;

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

type OnPinMenu = (e: React.MouseEvent, item: PinnedItem) => void;

/** A file someone shared with you, opened by its share. */
function SharedFileRow({
  id,
  path,
  fileType,
  depth,
  badge,
  onPinMenu,
}: {
  id: string;
  path: string;
  fileType: NoteFileType | null;
  depth: number;
  badge?: React.ReactNode;
  onPinMenu: OnPinMenu;
}) {
  const router = useRouter();
  const activeId = useActiveNoteId();
  const noteId = buildCollabNoteId(id);
  const title = withoutExtension(basename(path));
  return (
    <TreeRow
      depth={depth}
      label={title}
      icon={FILE_ICON[fileType ?? "md"]}
      active={activeId === noteId}
      badge={badge}
      onPress={() => router.push(noteHref(noteId, fileType))}
      onContextMenu={(e) => onPinMenu(e, { id: noteId, title, type: fileType ?? "md" })}
    />
  );
}

function FolderChildren({ nodes, depth, onPinMenu }: { nodes: TreeNode[]; depth: number; onPinMenu: OnPinMenu }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return (
    <>
      {nodes.map((node) => {
        const key = node.entry?.id ?? `${depth}:${node.name}`;
        if (node.entry && !node.entry.is_folder) {
          return <SharedFileRow key={key} id={node.entry.id} path={node.entry.path} fileType={node.entry.file_type} depth={depth} onPinMenu={onPinMenu} />;
        }
        const isOpen = open[key] ?? false;
        return (
          <div key={key}>
            <TreeRow
              depth={depth}
              label={node.name}
              icon={isOpen ? FolderOpen : Folder}
              open={isOpen}
              onPress={() => setOpen((o) => ({ ...o, [key]: !isOpen }))}
            />
            <Fold open={isOpen}>
              <FolderChildren nodes={node.children} depth={depth + 1} onPinMenu={onPinMenu} />
            </Fold>
          </div>
        );
      })}
    </>
  );
}

function SharedWithMeRow({ item, onPinMenu }: { item: SharedWithMeItem; onPinMenu: OnPinMenu }) {
  const colorFor = usePeerColor();
  const [open, setOpen] = useState(false);
  const [children, setChildren] = useState<TreeNode[] | null>(null);
  const [failed, setFailed] = useState(false);
  // Goes up when the owner changes, renames or moves something shared.
  const accessTick = useCollabStore((s) => s.accessTick);
  const { is_folder: isFolder, resource_id: folderId, path } = item;
  useEffect(() => {
    if (!isFolder || !open) return;
    let cancelled = false;
    collabApi.listFolder(folderId).then(
      (entries) => {
        if (cancelled) return;
        setFailed(false);
        setChildren(buildTree(path, entries));
      },
      () => !cancelled && setFailed(true)
    );
    return () => {
      cancelled = true;
    };
  }, [isFolder, open, folderId, path, accessTick]);
  const badge = (
    <>
      {item.permission === "viewer" && (
        <span data-tip="You can only view this" className="text-graphite dark:text-graphiteDark">
          <Eye size={13} aria-label="View only" />
        </span>
      )}
      <Avatar
        name={item.owner.display_name}
        title={`Shared by ${item.owner.display_name}`}
        avatarUrl={item.owner.avatar_url}
        color={colorFor(item.owner.user_id, item.owner.color)}
        size={16}
      />
    </>
  );

  if (!item.is_folder) {
    return <SharedFileRow id={item.resource_id} path={item.path} fileType={item.file_type} depth={1} badge={badge} onPinMenu={onPinMenu} />;
  }

  return (
    <div>
      <TreeRow depth={1} label={basename(item.path)} icon={open ? FolderOpen : Folder} open={open} badge={badge} onPress={() => setOpen(!open)} />
      <Fold open={open}>
        {failed && !children && <TreeHint depth={2}>Couldn&apos;t load this folder.</TreeHint>}
        {!children && !failed && <TreeHint depth={2}>Loading…</TreeHint>}
        {children && children.length === 0 && <TreeHint depth={2}>Empty</TreeHint>}
        {children && <FolderChildren nodes={children} depth={2} onPinMenu={onPinMenu} />}
      </Fold>
    </div>
  );
}

function SharedByMeRow({ item, onManage }: { item: SharedByMeItem; onManage: (target: ShareTarget) => void }) {
  const router = useRouter();
  const activeId = useActiveNoteId();
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const notes = useWorkspaceStore((s) => s.notes);
  const cloudNames = useCloudWorkspaceStore((s) => s.names);
  const ws = workspaces.find((w) => w.cloudKey === item.workspace_name);
  const localNote = ws && notes.find((n) => n.workspaceId === ws.id && n.path === item.path);
  // Your original — the local copy if this device has it, otherwise the cloud copy.
  const id = localNote ? localNote.id : buildCloudNoteId(item.workspace_name, item.path);
  const name = basename(item.path);
  const manage = () => onManage({ kind: "resource", resourceId: item.resource_id, name, isFolder: item.is_folder });

  return (
    <TreeRow
      depth={1}
      label={item.is_folder ? name : withoutExtension(name)}
      icon={item.is_folder ? Folder : FILE_ICON[item.file_type ?? "md"]}
      active={!item.is_folder && activeId === id}
      tip={`${cloudGroupLabel(cloudNames, workspaces, item.workspace_name)} / ${item.path.split("/").join(" / ")}`}
      onPress={() => (item.is_folder ? manage() : router.push(noteHref(id, item.file_type)))}
      onContextMenu={(e) => {
        e.preventDefault();
        manage();
      }}
      badge={
        <span
          data-tip={item.collaborator_count === 1 ? "Shared with 1 person" : `Shared with ${item.collaborator_count} people`}
          className="flex items-center gap-1 text-xs tabular-nums text-graphite dark:text-graphiteDark"
        >
          <Users size={12} aria-hidden="true" />
          {item.collaborator_count}
        </span>
      }
      actions={<RowAction label="Manage sharing" icon={UserPlus} onClick={manage} />}
    />
  );
}

/** The Shared tab: things shared with you, and things you share. */
export function SharedSection() {
  const available = useCollabStore((s) => s.available);
  const withMe = useCollabStore((s) => s.sharedWithMe);
  const byMe = useCollabStore((s) => s.sharedByMe);
  const [managing, setManaging] = useState<ShareTarget | null>(null);
  const [withMeOpen, toggleWithMe] = useRememberedOpen("shared-with-me");
  const [byMeOpen, toggleByMe] = useRememberedOpen("shared-by-me");
  const pin = useMenu<PinnedItem>();

  if (available === false || (withMe.length === 0 && byMe.length === 0)) {
    return (
      <p className="px-2 py-1 text-[13px] text-graphite dark:text-graphiteDark">
        {available === false
          ? "Sharing isn't available right now."
          : "Nothing shared yet. To share something, open its menu in the Local or Cloud tab and pick Share."}
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {withMe.length > 0 && (
        <div>
          <TreeRow depth={0} kind="root" label="Shared with me" open={withMeOpen} onPress={toggleWithMe} />
          <Fold open={withMeOpen}>
            {withMe.map((item) => (
              <SharedWithMeRow key={item.resource_id} item={item} onPinMenu={pin.openAt} />
            ))}
          </Fold>
        </div>
      )}
      {byMe.length > 0 && (
        <div>
          <TreeRow depth={0} kind="root" label="Shared by me" open={byMeOpen} onPress={toggleByMe} />
          <Fold open={byMeOpen}>
            {byMe.map((item) => (
              <SharedByMeRow key={item.resource_id} item={item} onManage={setManaging} />
            ))}
          </Fold>
        </div>
      )}
      {pin.menu && <PinMenu item={pin.menu.data} position={pin.menu} onClose={pin.close} />}
      {managing && <ShareDialog open onClose={() => setManaging(null)} target={managing} />}
    </div>
  );
}
