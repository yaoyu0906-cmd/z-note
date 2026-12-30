"use client";

import { useMemo } from "react";
import { placeLabel, resolvePlace, type NewFilePlace } from "@/lib/newFilePlace";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useCloudWorkspaceStore } from "@/lib/store/useCloudWorkspaceStore";
import { useUIStore } from "@/lib/store/useUIStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";

/** Where New file puts a file right now, and how to say it. */
export function useNewFilePlace(): { place: NewFilePlace; label: string; labelFor: (place: NewFilePlace) => string } {
  const tab = useUIStore((s) => s.sidebarTab);
  const localPlace = useUIStore((s) => s.localPlace);
  const cloudPlace = useUIStore((s) => s.cloudPlace);
  const signedIn = useAuthStore((s) => s.status === "signed-in");
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeWorkspaceId);
  const cloudGroups = useCloudWorkspaceStore((s) => s.groupFolders);
  const cloudLabels = useCloudWorkspaceStore((s) => s.shownLabels);

  return useMemo(() => {
    const mainKey = workspaces.find((w) => w.id === activeWorkspaceId)?.cloudKey;
    const place = resolvePlace({
      tab,
      signedIn,
      workspaces,
      activeWorkspaceId,
      localPlace,
      // Nothing opened there yet: the cloud side of the main folder.
      cloudPlace: cloudPlace ?? (mainKey ? { group: mainKey, folderPath: "" } : null),
      cloudGroups: cloudGroups ?? {},
    });
    const labelFor = (p: NewFilePlace) =>
      p.kind === "cloud" && !p.group && !cloudGroups ? "Cloud" : placeLabel(p, { workspaces, cloudLabels });
    return { place, label: labelFor(place), labelFor };
  }, [tab, signedIn, workspaces, activeWorkspaceId, localPlace, cloudPlace, cloudGroups, cloudLabels]);
}
