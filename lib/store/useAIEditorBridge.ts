import { create } from "zustand";

export type AIApplyMode = "replace" | "insert-below" | "insert-at-cursor";

export interface AIEditorTarget {
  getSelection: () => { text: string; hasSelection: boolean };
  getWholeText: () => string;
  /** Applies a quick action's finished result to the live document. Only
   *  ever called from an explicit user click (Replace/Insert) — never
   *  automatically — per CLAUDE.md §5. */
  applyResult: (result: string, mode: AIApplyMode) => void;
}

/**
 * Lets the TopBar quick-actions menu and the floating selection toolbar
 * act on "whichever note editor is currently mounted" without either of
 * them needing to know if that's MarkdownEditor or RichNoteEditor — same
 * shape of problem useActiveEditorStore already solves for Ctrl+S, so
 * this follows the same registration pattern (register on mount, clear on
 * unmount, keyed by note id).
 */
interface AIEditorBridgeState {
  targets: Record<string, AIEditorTarget>;
  registerAITarget: (noteId: string, target: AIEditorTarget | null) => void;
  getAITarget: (noteId: string) => AIEditorTarget | undefined;
}

export const useAIEditorBridge = create<AIEditorBridgeState>((set, get) => ({
  targets: {},
  registerAITarget: (noteId, target) =>
    set((state) => {
      if (!target) {
        if (!(noteId in state.targets)) return state;
        const next = { ...state.targets };
        delete next[noteId];
        return { targets: next };
      }
      return { targets: { ...state.targets, [noteId]: target } };
    }),
  getAITarget: (noteId) => get().targets[noteId],
}));
