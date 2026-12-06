"use client";

import { useState, useRef, useEffect } from "react";
import { Sparkles, Bot } from "lucide-react";
import { useUIStore } from "@/lib/store/useUIStore";
import { SidebarToggle } from "@/components/layout/Sidebar";
import { WorkspaceSwitcher } from "@/components/layout/WorkspaceSwitcher";
import { AccountMenu } from "@/components/layout/AccountMenu";
import { Kbd, IconButton } from "@/components/ui";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { useAIEditorBridge } from "@/lib/store/useAIEditorBridge";
import { useSettingsStore } from "@/lib/store/useSettingsStore";
import { useApiKeyStore } from "@/lib/store/useApiKeyStore";
import { QuickActionButtons } from "@/components/ai/QuickActionButtons";
import { applyOptionsFor } from "@/components/ai/SelectionToolbar";
import type { AIQuickAction } from "@/lib/types/ai";

export function TopBar() {
  const setCommandPaletteOpen = useUIStore((s) => s.setCommandPaletteOpen);
  const aiPanelOpen = useUIStore((s) => s.aiPanelOpen);
  const setAIPanelOpen = useUIStore((s) => s.setAIPanelOpen);
  const [quickActionsOpen, setQuickActionsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const activeTabId = useTabsStore((s) => s.activeTabByPane.primary);
  const activeTab = useTabsStore((s) => s.tabs.find((t) => t.id === s.activeTabByPane.primary));
  const bridgeTarget = useAIEditorBridge((s) => (activeTabId ? s.targets[activeTabId] : undefined));

  const quickActionsProvider = useSettingsStore((s) => s.quickActionsProvider);
  const quickActionsModels = useSettingsStore((s) => s.quickActionsModels);
  const thinkingLevels = useSettingsStore((s) => s.thinkingLevels);
  // Quick Actions (this menu + the floating selection toolbar) use their
  // own provider/model, set independently in Settings → AI, from the
  // conversational AI panel's `activeProvider` — see useSettingsStore.ts.
  const apiKey = useApiKeyStore((s) => s.keys[quickActionsProvider]) ?? null;

  // Canvas gets its own AI entry point (Sparkles button in CanvasTopBar,
  // with canvas-specific fast actions) — showing the generic text quick
  // actions here too would be a second, conflicting way to do the same
  // job, so both TopBar AI buttons hide while a canvas is active.
  const isCanvasActive = activeTab?.type === "canvas";

  useEffect(() => {
    function handlePointerDown(e: PointerEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setQuickActionsOpen(false);
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, []);

  function getInput(action: AIQuickAction): string {
    if (!bridgeTarget) return "";
    if (action === "continue-writing") return bridgeTarget.getWholeText();
    const selection = bridgeTarget.getSelection();
    return selection.hasSelection ? selection.text : bridgeTarget.getWholeText();
  }

  function optionsFor(action: AIQuickAction) {
    const hasSelection = bridgeTarget?.getSelection().hasSelection ?? false;
    if (hasSelection) return applyOptionsFor(action);
    const isEdit = action === "rewrite" || action === "fix-grammar" || action === "translate";
    return isEdit ? [{ mode: "replace" as const, label: "Insert at cursor" }] : [{ mode: "insert-below" as const, label: "Insert" }];
  }

  return (
    <div className="flex items-center justify-between border-b border-line dark:border-lineDark bg-white dark:bg-surfaceDark px-3 py-2 gap-3">
      <div className="flex items-center gap-2">
        <SidebarToggle />
        <span className="text-sm font-semibold tracking-tight text-ink dark:text-inkDark">
          Z-Note
        </span>
      </div>

      <button
        onClick={() => setCommandPaletteOpen(true)}
        className="flex items-center gap-2 flex-1 max-w-md mx-auto text-left text-sm text-graphite dark:text-graphiteDark border border-line dark:border-lineDark rounded px-3 py-1.5 hover:border-accent dark:hover:border-accentDark"
      >
        <span className="flex-1">Search notes, run commands…</span>
        <Kbd>Ctrl+P</Kbd>
      </button>

      <div className="flex items-center gap-1.5">
        {!isCanvasActive && (
          <>
            <div className="relative" ref={menuRef}>
              <IconButton
                label="Quick actions"
                active={quickActionsOpen}
                onClick={() => setQuickActionsOpen((v) => !v)}
                disabled={!bridgeTarget}
              >
                <Sparkles size={15} />
              </IconButton>
              {quickActionsOpen && (
                <div className="absolute right-0 top-full mt-1 z-20 w-48 rounded-md border border-line dark:border-lineDark bg-white dark:bg-surfaceDark shadow-lg p-1">
                  <QuickActionButtons
                    layout="list"
                    provider={quickActionsProvider}
                    apiKey={apiKey}
                    model={quickActionsModels[quickActionsProvider]}
                    thinkingLevel={thinkingLevels[quickActionsProvider]}
                    getInput={getInput}
                    applyOptionsFor={optionsFor}
                    onApply={(mode, result) => bridgeTarget?.applyResult(result, mode)}
                  />
                </div>
              )}
            </div>

            <IconButton label="AI Assistant" active={aiPanelOpen} onClick={() => setAIPanelOpen(!aiPanelOpen)}>
              <Bot size={15} />
            </IconButton>
          </>
        )}
        <div className="w-px h-5 bg-line dark:bg-lineDark mx-0.5" />
        <WorkspaceSwitcher />
        <AccountMenu />
      </div>
    </div>
  );
}
