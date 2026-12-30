"use client";

import { Cloud, Monitor, type LucideIcon } from "lucide-react";
import { Menu, MenuSeparator } from "@/components/ui";
import { FolderPickList, type FolderPickGroup } from "@/components/workspace/FolderPickList";
import { flattenFolderPaths } from "@/lib/fs/fileSystemAccess";
import type { NewFilePlace } from "@/lib/newFilePlace";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useCloudWorkspaceStore } from "@/lib/store/useCloudWorkspaceStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";

/** Picking where new files go: every open folder, and the cloud when
 *  signed in. */
export function PlaceMenu({
  place,
  position,
  onClose,
  onPick,
}: {
  place: NewFilePlace;
  position: { x: number; y: number };
  onClose: () => void;
  onPick: (place: NewFilePlace) => void;
}) {
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const signedIn = useAuthStore((s) => s.status === "signed-in");
  const groupFolders = useCloudWorkspaceStore((s) => s.groupFolders);
  const labels = useCloudWorkspaceStore((s) => s.shownLabels);

  const local = workspaces.map((w) => ({ key: w.id, label: w.name, folders: w.folderTree ? flattenFolderPaths(w.folderTree) : [""] }));
  const cloud = Object.entries(groupFolders ?? {}).map(([key, folders]) => ({ key, label: labels[key] ?? key, folders }));
  const pick = (next: NewFilePlace) => {
    onClose();
    onPick(next);
  };

  return (
    <Menu position={position} onClose={onClose} className="w-60">
      <div className="max-h-80 overflow-y-auto zn-scroll">
        <Heading icon={Monitor}>On this computer</Heading>
        {local.length > 0 ? (
          <FolderPickList
            groups={local}
            picked={place.kind === "local" ? { key: place.workspaceId, folder: place.folderPath } : null}
            onPick={(workspaceId, folderPath) => pick({ kind: "local", workspaceId, folderPath })}
          />
        ) : (
          <Plain picked={place.kind === "browser"} onClick={() => pick({ kind: "browser" })}>
            This browser
          </Plain>
        )}
        {signedIn && (
          <>
            <MenuSeparator />
            <Heading icon={Cloud}>In the cloud</Heading>
            {cloud.length > 0 ? (
              <FolderPickList
                groups={cloud}
                picked={place.kind === "cloud" && place.group ? { key: place.group, folder: place.folderPath } : null}
                onPick={(group, folderPath) => pick({ kind: "cloud", group, folderPath })}
              />
            ) : (
              <Plain picked={place.kind === "cloud"} onClick={() => pick({ kind: "cloud", group: null, folderPath: "" })}>
                My Files
              </Plain>
            )}
          </>
        )}
      </div>
    </Menu>
  );
}

function Heading({ icon: Icon, children }: { icon: LucideIcon; children: string }) {
  return (
    <p className="flex items-center gap-1.5 px-3 py-1 text-xs text-graphite dark:text-graphiteDark">
      <Icon size={13} className="shrink-0" />
      {children}
    </p>
  );
}

function Plain({ picked, onClick, children }: { picked: boolean; onClick: () => void; children: string }) {
  const group: FolderPickGroup = { key: "only", label: children, folders: [""] };
  return <FolderPickList groups={[group]} picked={picked ? { key: "only", folder: "" } : null} onPick={onClick} />;
}
