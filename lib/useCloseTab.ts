"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { useDraftStore } from "@/lib/store/useDraftStore";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { noteHref, useActiveNoteId } from "@/lib/useOpenNote";

/** Closes a tab. If it's the one on screen, the next tab (or home) shows. */
export function useCloseTab() {
  const router = useRouter();
  const activeId = useActiveNoteId();
  return useCallback(
    (tabId: string) => {
      useTabsStore.getState().closeTab(tabId);
      useDraftStore.getState().clear(tabId);
      if (activeId !== tabId) return;
      const { tabs, activeTabByPane } = useTabsStore.getState();
      const next = tabs.find((t) => t.id === activeTabByPane.primary);
      if (next) router.push(noteHref(next.id, next.type));
      else if (tabs.length === 0) router.push("/");
    },
    [router, activeId]
  );
}
