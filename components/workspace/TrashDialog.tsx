"use client";

import { useEffect, useState } from "react";
import { FileText, File, NotebookText, LayoutGrid, Folder, RotateCcw, Trash2 } from "lucide-react";
import { Dialog, Button } from "@/components/ui";
import { deleteCloudTrash, listCloudTrash, restoreCloudTrash } from "@/lib/sync";
import { deleteLocalTrash, listLocalTrash, LOCAL_TRASH_DAYS } from "@/lib/localTrash";
import { notifyCloudListChanged } from "@/lib/cloudListEvents";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useCloudWorkspaceStore, cloudGroupLabel } from "@/lib/store/useCloudWorkspaceStore";
import type { NoteFileType } from "@/lib/fs/fileSystemAccess";

const TYPE_ICON: Record<NoteFileType, typeof FileText> = {
  md: FileText,
  txt: File,
  note: NotebookText,
  canvas: LayoutGrid,
};

interface Row {
  key: string;
  source: "local" | "cloud";
  batchId: string;
  /** Local: the open folder's id. Cloud: the cloud group key. */
  group: string;
  groupName: string;
  path: string;
  isFolder: boolean;
  fileType: NoteFileType;
  fileCount: number;
  deletedAt: string;
}

function typeOf(path: string): NoteFileType {
  const ext = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase();
  return ext === "txt" || ext === "note" || ext === "canvas" ? ext : "md";
}

function daysLeft(deletedAt: string): number {
  const ms = new Date(deletedAt).getTime() + LOCAL_TRASH_DAYS * 24 * 60 * 60 * 1000 - Date.now();
  return Math.max(0, Math.ceil(ms / (24 * 60 * 60 * 1000)));
}

/**
 * Deleted files and folders, local and cloud, kept for 30 days. Restore
 * puts one back where it was; "Delete forever" (click twice) removes it
 * for good. Local items live in each folder's hidden .z-note-trash.
 */
export function TrashDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const signedIn = useAuthStore((s) => s.status === "signed-in");
  const cloudNames = useCloudWorkspaceStore((s) => s.names);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [cloudNotSetUp, setCloudNotSetUp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  async function load() {
    const found: Row[] = [];
    let failed = false;
    for (const ws of useWorkspaceStore.getState().workspaces) {
      try {
        for (const item of await listLocalTrash(ws.dirHandle)) {
          found.push({
            key: `local:${ws.id}:${item.batchId}`,
            source: "local",
            batchId: item.batchId,
            group: ws.id,
            groupName: ws.name,
            path: item.path,
            isFolder: item.isFolder,
            fileType: typeOf(item.path),
            fileCount: item.fileCount,
            deletedAt: item.deletedAt,
          });
        }
      } catch (err) {
        console.error("Couldn't read a folder's trash.", err);
        failed = true;
      }
    }
    let notSetUp = false;
    if (useAuthStore.getState().status === "signed-in") {
      try {
        const cloud = await listCloudTrash();
        notSetUp = cloud === null;
        for (const item of cloud ?? []) {
          found.push({
            key: `cloud:${item.batchId}`,
            source: "cloud",
            batchId: item.batchId,
            group: item.workspaceName,
            groupName:
              useCloudWorkspaceStore.getState().shownLabels[item.workspaceName] ??
              cloudGroupLabel(cloudNames, useWorkspaceStore.getState().workspaces, item.workspaceName),
            path: item.path,
            isFolder: item.isFolder,
            fileType: item.fileType ?? typeOf(item.path),
            fileCount: item.fileCount,
            deletedAt: item.deletedAt,
          });
        }
      } catch (err) {
        console.error("Couldn't load the cloud trash.", err);
        failed = true;
      }
    }
    found.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
    setCloudNotSetUp(notSetUp);
    setRows(found);
    if (failed) setMessage("Some of the trash couldn't be loaded. Try again.");
  }

  useEffect(() => {
    if (!open) return;
    setRows(null);
    setMessage(null);
    setConfirming(null);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, signedIn, workspaces.length]);

  async function restore(row: Row) {
    setBusy(true);
    setMessage(null);
    const problem =
      row.source === "local"
        ? await useWorkspaceStore.getState().restoreFromTrash(row.group, row.batchId)
        : await restoreCloudTrash(row.batchId);
    if (!problem && row.source === "cloud") notifyCloudListChanged();
    if (problem) setMessage(problem);
    await load();
    setBusy(false);
  }

  async function removeForever(row: Row | null) {
    const key = row?.key ?? "all";
    if (confirming !== key) {
      setConfirming(key);
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      if (row) {
        if (row.source === "local") {
          const ws = useWorkspaceStore.getState().workspaces.find((w) => w.id === row.group);
          if (ws) await deleteLocalTrash(ws.dirHandle, row.batchId);
        } else await deleteCloudTrash(row.batchId);
      } else {
        for (const ws of useWorkspaceStore.getState().workspaces) await deleteLocalTrash(ws.dirHandle, null);
        if (rows?.some((r) => r.source === "cloud")) await deleteCloudTrash(null);
      }
    } catch (err) {
      console.error("Couldn't delete from the trash.", err);
      setMessage("Couldn't delete it. Try again.");
    }
    setConfirming(null);
    await load();
    setBusy(false);
  }

  return (
    <Dialog open={open} onClose={onClose}>
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink dark:text-inkDark">Trash</h2>
          {rows && rows.length > 0 && (
            <Button
              size="sm"
              variant="danger"
              disabled={busy}
              onClick={() => removeForever(null)}
              onBlur={() => setConfirming(null)}
            >
              {confirming === "all" ? "Click again to empty" : "Empty trash"}
            </Button>
          )}
        </div>
        <p className="text-xs text-graphite dark:text-graphiteDark">
          Files you delete stay here for {LOCAL_TRASH_DAYS} days, then they&apos;re removed for good.
        </p>

        {message && <p className="text-xs text-red-600 dark:text-red-400">{message}</p>}

        <div className="max-h-80 overflow-y-auto zn-scroll border border-line dark:border-lineDark rounded-md">
          {rows === null && <p className="px-3 py-3 text-xs text-graphite dark:text-graphiteDark">Loading…</p>}
          {rows !== null && rows.length === 0 && (
            <p className="px-3 py-3 text-xs text-graphite dark:text-graphiteDark">The trash is empty.</p>
          )}
          {rows?.map((row) => {
            const Icon = row.isFolder ? Folder : TYPE_ICON[row.fileType] ?? FileText;
            const name = row.path.split("/").pop() || row.path;
            const where = [row.groupName, ...row.path.split("/").slice(0, -1)].join(" / ");
            const left = daysLeft(row.deletedAt);
            return (
              <div
                key={row.key}
                className="flex items-center gap-2 px-3 py-2 border-b last:border-b-0 border-line dark:border-lineDark"
              >
                <Icon size={14} className="shrink-0 text-graphite dark:text-graphiteDark" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-ink dark:text-inkDark truncate">{name}</p>
                  <p className="text-xs text-graphite dark:text-graphiteDark truncate">
                    <span className="mr-1 px-1 rounded bg-accentSoft dark:bg-accentSoftDark text-accent dark:text-accentDark">
                      {row.source === "local" ? "Local" : "Cloud"}
                    </span>
                    {where}
                    {row.isFolder && ` · ${row.fileCount} file${row.fileCount === 1 ? "" : "s"}`}
                    {` · ${left === 0 ? "removed today" : `${left} day${left === 1 ? "" : "s"} left`}`}
                  </p>
                </div>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => restore(row)}>
                  <RotateCcw size={12} /> Restore
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => removeForever(row)}
                  onBlur={() => setConfirming(null)}
                  className={confirming === row.key ? "!text-red-600 dark:!text-red-400" : ""}
                  aria-label="Delete forever"
                >
                  <Trash2 size={12} />
                  {confirming === row.key && "Delete forever?"}
                </Button>
              </div>
            );
          })}
        </div>

        {signedIn && cloudNotSetUp && (
          <p className="text-xs text-graphite dark:text-graphiteDark">
            The cloud trash isn&apos;t set up on this Z-Note server yet (supabase/cloud_trash.sql), so deleted cloud
            files are removed right away.
          </p>
        )}

        <div className="flex justify-end">
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
