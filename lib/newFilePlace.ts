/**
 * Where New file puts a file. The sidebar always shows it under the
 * button, and the New file window starts from it, so the two never disagree.
 */
export type NewFilePlace =
  | { kind: "local"; workspaceId: string; folderPath: string }
  /** group null: nothing in the cloud yet, a first group gets made. */
  | { kind: "cloud"; group: string | null; folderPath: string }
  /** No folder open: kept in this browser. */
  | { kind: "browser" };

export type SidebarTab = "local" | "cloud" | "shared";
export const FIRST_CLOUD_GROUP = "My Files";

interface OpenFolder {
  id: string;
  name: string;
  folderHandles: Record<string, unknown>;
}

export interface PlaceContext {
  tab: SidebarTab;
  signedIn: boolean;
  workspaces: OpenFolder[];
  activeWorkspaceId: string | null;
  /** The folder last opened, or picked by the person. */
  localPlace: { workspaceId: string; folderPath: string } | null;
  cloudPlace: { group: string; folderPath: string } | null;
  /** Every cloud folder, per group ("" is the group itself). */
  cloudGroups: Record<string, string[]>;
}

/** The folder itself, or the closest one above it that still exists. */
function closest(path: string, exists: (path: string) => boolean): string {
  let p = path;
  while (p && !exists(p)) p = p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "";
  return p;
}

export function resolvePlace(ctx: PlaceContext): NewFilePlace {
  if (ctx.tab === "cloud" && ctx.signedIn) {
    const groups = Object.keys(ctx.cloudGroups);
    if (groups.length === 0) return { kind: "cloud", group: null, folderPath: "" };
    const wanted = ctx.cloudPlace && ctx.cloudGroups[ctx.cloudPlace.group] ? ctx.cloudPlace : null;
    if (!wanted) return { kind: "cloud", group: groups[0], folderPath: "" };
    return {
      kind: "cloud",
      group: wanted.group,
      folderPath: closest(wanted.folderPath, (p) => ctx.cloudGroups[wanted.group].includes(p)),
    };
  }
  const byId = (id?: string | null) => ctx.workspaces.find((w) => w.id === id);
  const chosen = byId(ctx.localPlace?.workspaceId);
  const ws = chosen ?? byId(ctx.activeWorkspaceId) ?? ctx.workspaces[0];
  if (!ws) return { kind: "browser" };
  const folderPath = chosen ? closest(ctx.localPlace!.folderPath, (p) => p in ws.folderHandles) : "";
  return { kind: "local", workspaceId: ws.id, folderPath };
}

export function placeLabel(
  place: NewFilePlace,
  names: { workspaces: { id: string; name: string }[]; cloudLabels: Record<string, string> }
): string {
  if (place.kind === "browser") return "this browser";
  const parts = place.folderPath ? place.folderPath.split("/") : [];
  if (place.kind === "cloud") {
    const group = place.group ? names.cloudLabels[place.group] ?? place.group : FIRST_CLOUD_GROUP;
    return ["Cloud", group, ...parts].join(" / ");
  }
  return [names.workspaces.find((w) => w.id === place.workspaceId)?.name ?? "", ...parts].join(" / ");
}
