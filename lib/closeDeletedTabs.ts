"use client";

import { useTabsStore } from "@/lib/store/useTabsStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useCloudPinsStore } from "@/lib/store/useCloudPinsStore";
import { isRouteFor } from "@/lib/noteRoute";

/** Takes deleted cloud items out of Recent and Favorites. */
export function forgetDeleted(isDeleted: (id: string) => boolean) {
  useWorkspaceStore.getState().forgetRecent(isDeleted);
  useCloudPinsStore.getState().forget(isDeleted);
}

/** After something was deleted: closes the tabs it had open and, if the
 *  page was showing one of them, moves to whichever tab is now active
 *  (or home), so no tab is left pointing at a file that's gone. */
export function closeDeletedTabs(
  isDeleted: (tabId: string) => boolean,
  pathname: string,
  navigate: (href: string) => void
) {
  const tabs = useTabsStore.getState().tabs;
  const shown = tabs.find(
    (t) =>
      isDeleted(t.id) &&
      (isRouteFor(pathname, "/note", t.id) || isRouteFor(pathname, "/canvas", t.id))
  );
  useTabsStore.getState().closeTabsMatching(isDeleted);
  if (shown) goToActiveTab(navigate);
}

/** Shows the tab that's active now, or home when none is left. */
export function goToActiveTab(navigate: (href: string) => void) {
  const next = useTabsStore.getState().activeTabByPane.primary;
  const nextTab = next ? useTabsStore.getState().tabs.find((t) => t.id === next) : undefined;
  navigate(nextTab ? `${nextTab.type === "canvas" ? "/canvas" : "/note"}/${encodeURIComponent(nextTab.id)}` : "/");
}
