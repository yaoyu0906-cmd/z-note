import { create } from "zustand";
import type { ShareTarget } from "@/lib/collab/shareTarget";

interface UIState {
  /** The item whose Share dialog is open, when opened from a right-click
   *  menu (menus close on click, so the dialog lives in AppShell). */
  shareTarget: ShareTarget | null;
  openShare: (target: ShareTarget) => void;
  closeShare: () => void;

  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;

  quickNoteOpen: boolean;
  setQuickNoteOpen: (open: boolean) => void;

  sidebarCollapsed: boolean;
  toggleSidebar: () => void;

  aiPanelOpen: boolean;
  setAIPanelOpen: (open: boolean) => void;

  /** Opens the AI panel with a prompt ready to send — used by the home
   *  page's "Ask AI anything" entry. `aiPanelRequestId` bumps on every
   *  call so AppShell can key the panel and force a fresh auto-send even
   *  if it's already open, without losing conversation history (that
   *  lives in useAIConversationStore, independent of the component). */
  pendingAIPrompt: string | null;
  aiPanelRequestId: number;
  askAI: (prompt: string) => void;

  /** null = closed. workspaceId null means "use the active workspace" —
   *  used by the global "+" (Sidebar/Command Palette/shortcut), which
   *  isn't scoped to any one Explorer section. Explorer-driven opens
   *  always pass a concrete workspaceId + folderPath. */
  newFileDialogTarget: { workspaceId: string | null; folderPath: string } | null;
  openNewFileDialog: (target?: { workspaceId: string | null; folderPath: string }) => void;
  closeNewFileDialog: () => void;

  /** A tab close is pending confirmation because it has unsaved changes —
   *  shared so both the tab bar's close button and the Ctrl+W shortcut
   *  can trigger the same dialog instead of each needing their own copy
   *  of this state. */
  pendingTabClose: { id: string; type: string; label: string } | null;
  setPendingTabClose: (value: { id: string; type: string; label: string } | null) => void;

  /** A note to open with the cursor at the end of its text (the home
   *  page's Daily Note / To-do cards), consumed by the editor once the
   *  file's content has loaded. */
  focusAtEndNoteId: string | null;
  requestFocusAtEnd: (noteId: string) => void;
  clearFocusAtEnd: () => void;
}

export const useUIStore = create<UIState>((set) => ({
  shareTarget: null,
  openShare: (shareTarget) => set({ shareTarget }),
  closeShare: () => set({ shareTarget: null }),

  commandPaletteOpen: false,
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),

  quickNoteOpen: false,
  setQuickNoteOpen: (quickNoteOpen) => set({ quickNoteOpen }),

  sidebarCollapsed: false,
  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),

  aiPanelOpen: false,
  setAIPanelOpen: (aiPanelOpen) => set({ aiPanelOpen }),

  pendingAIPrompt: null,
  aiPanelRequestId: 0,
  askAI: (prompt) =>
    set((state) => ({ aiPanelOpen: true, pendingAIPrompt: prompt, aiPanelRequestId: state.aiPanelRequestId + 1 })),

  newFileDialogTarget: null,
  openNewFileDialog: (target) =>
    set({ newFileDialogTarget: target ?? { workspaceId: null, folderPath: "" } }),
  closeNewFileDialog: () => set({ newFileDialogTarget: null }),

  pendingTabClose: null,
  setPendingTabClose: (pendingTabClose) => set({ pendingTabClose }),

  focusAtEndNoteId: null,
  requestFocusAtEnd: (focusAtEndNoteId) => set({ focusAtEndNoteId }),
  clearFocusAtEnd: () => set({ focusAtEndNoteId: null }),
}));
