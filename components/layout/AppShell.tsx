"use client";

import { useEffect, type ReactNode } from "react";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopBar } from "@/components/layout/TopBar";
import { TabBar } from "@/components/layout/TabBar";
import { CommandPalette } from "@/components/layout/CommandPalette";
import { QuickNotePopup } from "@/components/layout/QuickNotePopup";
import { NewFileDialog } from "@/components/workspace/NewFileDialog";
import { SplitPane } from "@/components/layout/SplitPane";
import { AI_MAINTENANCE_MODE } from "@/lib/ai/maintenance";
import { AIPanel } from "@/components/ai/AIPanel";
import { ShareDialog } from "@/components/collab/ShareDialog";
import { CloudLinkDialog } from "@/components/workspace/CloudLinkDialog";
import { SyncConflictDialog } from "@/components/workspace/SyncConflictDialog";
import { RenameConflictDialog } from "@/components/workspace/RenameConflictDialog";
import { useKeyboardShortcuts } from "@/lib/keyboard/useKeyboardShortcuts";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useUIStore } from "@/lib/store/useUIStore";

export function AppShell({ children }: { children: ReactNode }) {
  useKeyboardShortcuts();
  const isSplit = useTabsStore((s) => s.isSplit);
  const restoreWorkspaces = useWorkspaceStore((s) => s.restoreWorkspaces);

  const aiPanelOpen = useUIStore((s) => s.aiPanelOpen);
  const setAIPanelOpen = useUIStore((s) => s.setAIPanelOpen);
  const pendingAIPrompt = useUIStore((s) => s.pendingAIPrompt);
  const aiPanelRequestId = useUIStore((s) => s.aiPanelRequestId);
  const shareTarget = useUIStore((s) => s.shareTarget);
  const closeShare = useUIStore((s) => s.closeShare);

  // Canvas hosts its own AI panel (CanvasAIPanel, docked inside
  // CanvasEditor with canvas-specific fast actions) — this generic panel
  // stays hidden while a canvas is the active tab so there's never two AI
  // panels competing for the same space.
  const activeTabType = useTabsStore((s) => s.tabs.find((t) => t.id === s.activeTabByPane.primary)?.type);
  const isCanvasActive = activeTabType === "canvas";

  useEffect(() => {
    restoreWorkspaces();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Consume the pending prompt once it's been handed to AIPanel as an
  // initial prop — AIPanel only reads it at mount (see its
  // sentInitialRef), so clearing it here doesn't cause a second send.
  useEffect(() => {
    if (pendingAIPrompt !== null) useUIStore.setState({ pendingAIPrompt: null });
  }, [pendingAIPrompt]);

  return (
    <div className="h-screen flex flex-col bg-paper dark:bg-paperDark">
      <TopBar />
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <Sidebar />
        <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
          <TabBar />
          <main className="flex-1 min-h-0 overflow-hidden flex">
            <div
              className={
                isSplit
                  ? "flex-1 min-h-0 min-w-0 overflow-auto zn-scroll border-r border-line dark:border-lineDark"
                  : "flex-1 min-h-0 min-w-0 overflow-auto zn-scroll"
              }
            >
              {children}
            </div>
            {isSplit && (
              <div className="flex-1 min-h-0 min-w-0 overflow-auto zn-scroll">
                <SplitPane />
              </div>
            )}
            {!AI_MAINTENANCE_MODE && aiPanelOpen && !isCanvasActive && (
              <AIPanel
                key={aiPanelRequestId}
                initialPrompt={pendingAIPrompt ?? undefined}
                onClose={() => setAIPanelOpen(false)}
              />
            )}
          </main>
        </div>
      </div>
      <CommandPalette />
      <QuickNotePopup />
      <NewFileDialog />
      {shareTarget && <ShareDialog open onClose={closeShare} target={shareTarget} />}
      <CloudLinkDialog />
      <SyncConflictDialog />
      <RenameConflictDialog />
    </div>
  );
}
