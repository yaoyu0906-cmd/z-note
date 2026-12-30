"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Columns2, X } from "lucide-react";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useActiveEditorStore } from "@/lib/store/useActiveEditorStore";
import { useDraftStore } from "@/lib/store/useDraftStore";
import { useUIStore } from "@/lib/store/useUIStore";
import { useCloseTab } from "@/lib/useCloseTab";
import { useActiveNoteId } from "@/lib/useOpenNote";
import { useShortcutKeys } from "@/lib/keyboard/useShortcutKeys";
import { IconButton } from "@/components/ui";
import { UnsavedChangesDialog } from "@/components/layout/UnsavedChangesDialog";

export function TabBar() {
  const router = useRouter();
  const activeId = useActiveNoteId();
  const { tabs, setActiveTab, isSplit, toggleSplit } = useTabsStore();
  const finishCloseTab = useCloseTab();
  const barRef = useRef<HTMLDivElement>(null);
  const activeTabRef = useRef<HTMLDivElement>(null);
  const notes = useWorkspaceStore((s) => s.notes);
  const pendingClose = useUIStore((s) => s.pendingTabClose);
  const setPendingClose = useUIStore((s) => s.setPendingTabClose);
  const [saving, setSaving] = useState(false);
  const splitKeys = useShortcutKeys("split-editor");
  const closeKeys = useShortcutKeys("close-tab");

  // With more tabs than fit, keep the open one in view, also when the bar
  // gets narrower.
  useEffect(() => {
    const show = () => activeTabRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    show();
    const watch = new ResizeObserver(show);
    if (barRef.current) watch.observe(barRef.current);
    return () => watch.disconnect();
  }, [activeId, tabs.length]);

  function openTab(tabId: string, type: string) {
    setActiveTab(tabId);
    const base = type === "canvas" ? "/canvas" : "/note";
    router.push(`${base}/${encodeURIComponent(tabId)}`);
  }

  function requestCloseTab(tabId: string, type: string, label: string) {
    const tab = tabs.find((t) => t.id === tabId);
    if (tab?.isDirty) {
      setPendingClose({ id: tabId, type, label });
      return;
    }
    finishCloseTab(tabId);
  }

  async function handleDialogSave() {
    if (!pendingClose) return;
    setSaving(true);
    try {
      let saveFn = useActiveEditorStore.getState().saveFns[pendingClose.id];
      if (!saveFn) {
        // The editor isn't currently mounted (a background tab, or the
        // inactive side of a split) — its live save function only exists
        // while it's mounted, so open it first and give it a moment to
        // register, then try again.
        openTab(pendingClose.id, pendingClose.type);
        await new Promise((resolve) => setTimeout(resolve, 200));
        saveFn = useActiveEditorStore.getState().saveFns[pendingClose.id];
      }
      await saveFn?.();
      finishCloseTab(pendingClose.id);
    } finally {
      setSaving(false);
      setPendingClose(null);
    }
  }

  function handleDialogDiscard() {
    if (!pendingClose) return;
    useDraftStore.getState().clear(pendingClose.id);
    finishCloseTab(pendingClose.id);
    setPendingClose(null);
  }

  return (
    <div className="flex items-center border-b border-line dark:border-lineDark bg-white dark:bg-surfaceDark px-1">
      <div ref={barRef} className="flex min-w-0 flex-1 overflow-x-auto zn-scroll">
        {tabs.map((tab) => {
          const active = activeId === tab.id;
          const label = notes.find((n) => n.id === tab.id)?.title ?? tab.title;
          return (
            <div
              key={tab.id}
              ref={active ? activeTabRef : undefined}
              className={`group flex shrink-0 items-center border-r border-line pr-1.5 text-sm dark:border-lineDark ${
                active
                  ? "bg-accentSoft dark:bg-accentSoftDark text-accent dark:text-accentDark"
                  : "text-graphite dark:text-graphiteDark hover:bg-paper dark:hover:bg-paperDark"
              }`}
            >
              <button
                type="button"
                onClick={() => openTab(tab.id, tab.type)}
                aria-current={active ? "page" : undefined}
                className="flex items-center gap-2 whitespace-nowrap rounded py-2 pl-3 pr-1 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent dark:focus-visible:ring-accentDark"
              >
                <span className="truncate max-w-[140px]" data-tip-cut={label}>{label}</span>
                {tab.isSaving ? (
                  <span className="h-1.5 w-1.5 rounded-full bg-yellow-500" data-tip="Saving…" />
                ) : (
                  tab.isDirty && <span className="h-1.5 w-1.5 rounded-full bg-green-500" data-tip="Unsaved changes" />
                )}
              </button>
              <button
                type="button"
                onClick={() => requestCloseTab(tab.id, tab.type, label)}
                className="flex h-5 w-5 items-center justify-center rounded opacity-0 outline-none hover:text-ink focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent group-hover:opacity-100 text-graphite dark:text-graphiteDark dark:hover:text-inkDark dark:focus-visible:ring-accentDark"
                aria-label={`Close ${label}`}
                data-tip="Close"
                data-keys={active ? closeKeys : undefined}
              >
                <X size={13} />
              </button>
            </div>
          );
        })}
        {tabs.length === 0 && (
          <div className="px-3 py-2 text-sm text-graphite dark:text-graphiteDark">No tabs open</div>
        )}
      </div>
      <IconButton label="Split the editor" shortcut={splitKeys} active={isSplit} onClick={toggleSplit}>
        <Columns2 size={15} />
      </IconButton>

      <UnsavedChangesDialog
        open={pendingClose !== null}
        name={pendingClose?.label ?? ""}
        saving={saving}
        onSave={handleDialogSave}
        onDiscard={handleDialogDiscard}
        onCancel={() => setPendingClose(null)}
      />
    </div>
  );
}
