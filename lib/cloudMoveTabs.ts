"use client";

import { useTabsStore } from "@/lib/store/useTabsStore";
import { buildCloudNoteId } from "@/lib/cloudNote";
import { carryOver } from "@/lib/useRenameNote";
import { isRouteFor } from "@/lib/noteRoute";

/** After a cloud file or folder moved: every open tab of a file that
 *  moved gets its new id (keeping unsaved text), and if the page was
 *  showing one of them it moves to the new address. */
export function followCloudMove(
  fromWorkspace: string,
  oldPath: string,
  toWorkspace: string,
  newPath: string,
  isFolder: boolean,
  pathname: string,
  replace: (href: string) => void
) {
  const oldId = buildCloudNoteId(fromWorkspace, oldPath);
  for (const tab of useTabsStore.getState().tabs) {
    let movedPath: string | null = null;
    if (tab.id === oldId) movedPath = newPath;
    else if (isFolder && tab.id.startsWith(`${oldId}/`)) movedPath = newPath + tab.id.slice(oldId.length);
    if (!movedPath) continue;
    const newId = buildCloudNoteId(toWorkspace, movedPath);
    const title = (movedPath.split("/").pop() ?? movedPath).replace(/\.[^./]+$/, "");
    carryOver(tab.id, newId, title);
    for (const base of ["/note", "/canvas"]) {
      if (isRouteFor(pathname, base, tab.id)) replace(`${base}/${encodeURIComponent(newId)}`);
    }
  }
}
