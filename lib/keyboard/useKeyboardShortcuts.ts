"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useUIStore } from "@/lib/store/useUIStore";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { useSettingsStore } from "@/lib/store/useSettingsStore";
import { useActiveEditorStore } from "@/lib/store/useActiveEditorStore";
import { eventToKeyString, isTypingWithAlt } from "@/lib/keyboard/keyString";
import { TAB_KEYS } from "@/lib/keyboard/shortcutRules";
import { noteHref, useActiveNoteId } from "@/lib/useOpenNote";
import { useCloseTab } from "@/lib/useCloseTab";
import { SCRATCH_PAD_NOTE_ID } from "@/lib/scratchPad";
import { AI_MAINTENANCE_MODE } from "@/lib/ai/maintenance";
import type { Tab } from "@/lib/types/tabs";

/** Is this key press one of the app's shortcuts? Ctrl+B doesn't count: in
 *  a note that's bold. */
export function isAppShortcut(e: KeyboardEvent): boolean {
  const keys = eventToKeyString(e);
  return keys !== "Ctrl+B" && useSettingsStore.getState().shortcuts.some((s) => s.keys === keys);
}

export function useKeyboardShortcuts() {
  const router = useRouter();
  const shortcuts = useSettingsStore((s) => s.shortcuts);
  const activeId = useActiveNoteId();
  const closeTab = useCloseTab();

  useEffect(() => {
    function goTo(tab: Tab | undefined) {
      if (!tab) return;
      useTabsStore.getState().setActiveTab(tab.id);
      router.push(noteHref(tab.id, tab.type));
    }

    function handler(e: KeyboardEvent) {
      // Already used by whatever has the cursor (Ctrl+B in a rich note is
      // bold), or a letter typed with Option on a Mac.
      if (e.defaultPrevented || isTypingWithAlt(e)) return;
      const pressed = eventToKeyString(e);
      // Alt with the number pad types a character by its code on Windows.
      const tabNumber = e.code?.startsWith("Numpad") ? null : TAB_KEYS.exec(pressed)?.[1];
      const action = shortcuts.find((s) => s.keys === pressed)?.id;
      if (!action && !tabNumber) return;
      if (action === "ai-panel" && AI_MAINTENANCE_MODE) return;

      e.preventDefault();
      // A window is open: nothing behind it should change.
      if (document.querySelector('[aria-modal="true"]')) return;
      const { tabs, toggleSplit } = useTabsStore.getState();
      if (tabNumber) {
        goTo(tabs[Number(tabNumber) - 1]);
        return;
      }
      // Holding the keys down goes on through the tabs, but doesn't close
      // them all or flip something back and forth.
      if (e.repeat && action !== "next-tab" && action !== "prev-tab") return;
      const ui = useUIStore.getState();

      switch (action) {
        case "new-note":
          ui.openNewFileDialog();
          break;
        case "quick-note":
          ui.setQuickNoteOpen(true);
          break;
        case "scratch-pad":
          router.push(`/note/${SCRATCH_PAD_NOTE_ID}`);
          break;
        case "command-palette":
          ui.setCommandPaletteOpen(true);
          break;
        case "ai-panel":
          ui.setAIPanelOpen(true);
          break;
        case "split-editor":
          toggleSplit();
          break;
        case "toggle-sidebar":
          ui.toggleSidebar();
          break;
        case "close-tab": {
          const tab = tabs.find((t) => t.id === activeId);
          if (!tab) break;
          // Same confirmation the tab bar's close button uses — shared via
          // useUIStore so both trigger the identical dialog.
          if (tab.isDirty) ui.setPendingTabClose({ id: tab.id, type: tab.type, label: tab.title });
          else closeTab(tab.id);
          break;
        }
        case "toggle-page-view":
          // Handled locally by the focused PageBlock instance via a custom event,
          // since only one Page block should react at a time.
          window.dispatchEvent(new CustomEvent("z-note:toggle-page-view"));
          break;
        case "save-note":
          useActiveEditorStore.getState().triggerSave();
          break;
        case "next-tab":
        case "prev-tab": {
          const at = tabs.findIndex((t) => t.id === activeId);
          const step = action === "next-tab" ? 1 : -1;
          goTo(at === -1 ? tabs[0] : tabs[(at + step + tabs.length) % tabs.length]);
          break;
        }
      }
    }

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [shortcuts, router, activeId, closeTab]);
}
