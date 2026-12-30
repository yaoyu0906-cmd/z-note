import { create } from "zustand";
import type { ThemeMode } from "@/lib/types/theme";
import {
  DEFAULT_AI_FEATURE_FLAGS,
  DEFAULT_THINKING_LEVELS,
  type AIFeatureFlags,
  type ThinkingLevel,
} from "@/lib/types/ai";
import type { ShortcutBinding, CanvasShortcutAction, CanvasShortcutBinding } from "@/lib/types/shortcuts";
import { DEFAULT_SHORTCUTS, DEFAULT_CANVAS_SHORTCUTS } from "@/lib/keyboard/shortcuts";
import { DEFAULT_MODELS, type Provider } from "@/lib/ai/providers";

export interface CanvasSettings {
  /** After finishing a shape/drawing tool, jump back to the Move tool so
   *  the next click doesn't accidentally draw another element. */
  switchToMoveAfterTool: boolean;
  /** Whether arrow keys pan the canvas when nothing is selected. */
  arrowKeyPanEnabled: boolean;
  /** Pixels panned per arrow-key press at 100% zoom (Shift multiplies this). */
  panAmount: number;
}

export const DEFAULT_CANVAS_SETTINGS: CanvasSettings = {
  switchToMoveAfterTool: true,
  arrowKeyPanEnabled: true,
  panAmount: 40,
};

interface SettingsState {
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;

  /** Periodically saves every dirty open note/canvas — Settings →
   *  Workspace, on by default. Reuses the same per-note save functions
   *  (useActiveEditorStore) and dirty tracking (useDraftStore) that power
   *  Ctrl+S and the close-tab dialog, so an autosaved note goes through
   *  the exact same write-to-disk/push-to-cloud path a manual save does. */
  autosaveEnabled: boolean;
  setAutosaveEnabled: (enabled: boolean) => void;

  aiFeatureFlags: AIFeatureFlags;
  toggleAIFeature: (flag: keyof AIFeatureFlags) => void;

  activeProvider: Provider;
  setActiveProvider: (provider: Provider) => void;
  selectedModels: Record<Provider, string>;
  setModel: (provider: Provider, model: string) => void;
  thinkingLevels: Record<Provider, ThinkingLevel>;
  setThinkingLevel: (provider: Provider, level: ThinkingLevel) => void;

  /** Provider + model used by every Quick Action (Summarize, Rewrite,
   *  Explain, Fix Grammar, Continue Writing, Translate) — both the
   *  TopBar's Sparkles menu and the floating selection toolbar, since
   *  they share one execution path (see useQuickActionRunner). Kept
   *  independent from `activeProvider`/`selectedModels`, which back the
   *  conversational AI panel, so someone can e.g. run quick edits on a
   *  cheap/fast model while keeping a stronger one for the assistant. */
  quickActionsProvider: Provider;
  setQuickActionsProvider: (provider: Provider) => void;
  quickActionsModels: Record<Provider, string>;
  setQuickActionsModel: (provider: Provider, model: string) => void;

  /** "Sync API keys across devices" (Settings → AI) — off by default. The
   *  vault itself always lives locally first (lib/localVault.ts); this
   *  only controls whether lib/apiKeys.ts additionally mirrors it to the
   *  existing encrypted Supabase vault. No-op while signed out or when no
   *  Supabase project is configured. */
  aiKeySyncEnabled: boolean;
  setAIKeySyncEnabled: (enabled: boolean) => void;

  /** Global permission gate for the AI panel's "search my notes" context
   *  source — separate from the per-conversation toggle, so a user who
   *  never wants AI touching workspace content at all can turn the
   *  capability off entirely rather than remembering to leave it
   *  unchecked every time (CLAUDE.md §2, §7). */
  aiWorkspaceSearchAllowed: boolean;
  setAIWorkspaceSearchAllowed: (enabled: boolean) => void;

  /** Folder paths (relative to their workspace root) excluded from AI
   *  workspace search even when the feature is otherwise allowed — the
   *  "configure what workspace content AI can search" control from
   *  CLAUDE.md §2. */
  aiExcludedSearchFolders: string[];
  toggleAIExcludedSearchFolder: (path: string) => void;

  /** Remembered so the translate quick action doesn't ask every time. */
  lastTranslateLanguage: string;
  setLastTranslateLanguage: (language: string) => void;

  shortcuts: ShortcutBinding[];
  setShortcut: (id: ShortcutBinding["id"], keys: string) => void;
  resetShortcuts: () => void;

  canvasSettings: CanvasSettings;
  setCanvasSetting: <K extends keyof CanvasSettings>(key: K, value: CanvasSettings[K]) => void;

  canvasShortcuts: CanvasShortcutBinding[];
  setCanvasShortcut: (id: CanvasShortcutAction, keys: string) => void;
  resetCanvasShortcuts: () => void;
}

export const useSettingsStore = create<SettingsState>((set) => ({
  themeMode: "light",
  setThemeMode: (themeMode) => set({ themeMode }),

  autosaveEnabled: true,
  setAutosaveEnabled: (autosaveEnabled) => set({ autosaveEnabled }),

  aiFeatureFlags: DEFAULT_AI_FEATURE_FLAGS,
  toggleAIFeature: (flag) =>
    set((state) => ({
      aiFeatureFlags: { ...state.aiFeatureFlags, [flag]: !state.aiFeatureFlags[flag] },
    })),

  activeProvider: "anthropic",
  setActiveProvider: (activeProvider) => set({ activeProvider }),

  selectedModels: {
    openai: DEFAULT_MODELS.openai[0],
    anthropic: DEFAULT_MODELS.anthropic[0],
    gemini: DEFAULT_MODELS.gemini[0],
  },
  setModel: (provider, model) =>
    set((state) => ({ selectedModels: { ...state.selectedModels, [provider]: model } })),

  thinkingLevels: DEFAULT_THINKING_LEVELS,
  setThinkingLevel: (provider, level) =>
    set((state) => ({ thinkingLevels: { ...state.thinkingLevels, [provider]: level } })),

  quickActionsProvider: "anthropic",
  setQuickActionsProvider: (quickActionsProvider) => set({ quickActionsProvider }),
  quickActionsModels: {
    openai: DEFAULT_MODELS.openai[0],
    anthropic: DEFAULT_MODELS.anthropic[0],
    gemini: DEFAULT_MODELS.gemini[0],
  },
  setQuickActionsModel: (provider, model) =>
    set((state) => ({ quickActionsModels: { ...state.quickActionsModels, [provider]: model } })),

  aiKeySyncEnabled: false,
  setAIKeySyncEnabled: (aiKeySyncEnabled) => set({ aiKeySyncEnabled }),

  aiWorkspaceSearchAllowed: true,
  setAIWorkspaceSearchAllowed: (aiWorkspaceSearchAllowed) => set({ aiWorkspaceSearchAllowed }),

  aiExcludedSearchFolders: [],
  toggleAIExcludedSearchFolder: (path) =>
    set((state) => ({
      aiExcludedSearchFolders: state.aiExcludedSearchFolders.includes(path)
        ? state.aiExcludedSearchFolders.filter((p) => p !== path)
        : [...state.aiExcludedSearchFolders, path],
    })),

  lastTranslateLanguage: "",
  setLastTranslateLanguage: (lastTranslateLanguage) => set({ lastTranslateLanguage }),

  shortcuts: DEFAULT_SHORTCUTS,
  setShortcut: (id, keys) =>
    set((state) => ({
      shortcuts: state.shortcuts.map((s) => (s.id === id ? { ...s, keys } : s)),
    })),
  resetShortcuts: () => set({ shortcuts: DEFAULT_SHORTCUTS }),

  canvasSettings: DEFAULT_CANVAS_SETTINGS,
  setCanvasSetting: (key, value) =>
    set((state) => ({ canvasSettings: { ...state.canvasSettings, [key]: value } })),

  canvasShortcuts: DEFAULT_CANVAS_SHORTCUTS,
  setCanvasShortcut: (id, keys) =>
    set((state) => ({
      canvasShortcuts: state.canvasShortcuts.map((s) => (s.id === id ? { ...s, keys } : s)),
    })),
  resetCanvasShortcuts: () => set({ canvasShortcuts: DEFAULT_CANVAS_SHORTCUTS }),
}));
