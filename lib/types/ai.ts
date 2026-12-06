import type { Provider } from "@/lib/ai/providers";

export interface AIFeatureFlags {
  chat: boolean;
  inline: boolean;
  slashCommands: boolean;
  autocomplete: boolean;
  quickActions: boolean;
}

export const DEFAULT_AI_FEATURE_FLAGS: AIFeatureFlags = {
  chat: true,
  inline: true,
  slashCommands: true,
  autocomplete: true,
  quickActions: true,
};

export interface AIProviderPreference {
  provider: Provider;
  model: string;
  enabled: boolean;
}

/** How hard the model should "think" before answering, where the
 *  provider supports it — mapped to each provider's own reasoning knob in
 *  lib/ai/providers.ts (Anthropic extended thinking budget, Gemini
 *  thinkingConfig, OpenAI reasoning_effort). "off" skips the parameter
 *  entirely rather than sending a zero budget, since not every model on
 *  every provider accepts the field at all. */
export type ThinkingLevel = "off" | "low" | "medium" | "high";

export const DEFAULT_THINKING_LEVELS: Record<Provider, ThinkingLevel> = {
  openai: "off",
  anthropic: "off",
  gemini: "off",
};

/** A single quick text action, available both from the selection toolbar
 *  and the AI panel — see CLAUDE.md §4. "custom" opens a free-text prompt
 *  instead of running with a fixed instruction. */
export type AIQuickAction =
  | "summarize"
  | "rewrite"
  | "explain"
  | "fix-grammar"
  | "continue-writing"
  | "translate"
  | "custom";

export const QUICK_ACTION_LABELS: Record<AIQuickAction, string> = {
  summarize: "Summarize",
  rewrite: "Rewrite",
  explain: "Explain",
  "fix-grammar": "Fix grammar",
  "continue-writing": "Continue writing",
  translate: "Translate",
  custom: "Custom prompt",
};

/** Whether a quick action's result is a direct edit (needs review before
 *  touching the document — CLAUDE.md §5) or a side answer that can just
 *  be shown (summary/explanation), plus what a review dialog should
 *  default to offering. */
export const QUICK_ACTION_IS_EDIT: Record<AIQuickAction, boolean> = {
  summarize: false,
  rewrite: true,
  explain: false,
  "fix-grammar": true,
  "continue-writing": true,
  translate: true,
  custom: false,
};

export interface AIMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** Set while a streamed response is still arriving. */
  streaming?: boolean;
  createdAt: string;
}

/** What the AI panel is allowed to send as context for the *next*
 *  message — explicit and inspectable, never silently expanded (CLAUDE.md
 *  §2, §7). `workspaceSearch` triggers lib/ai/workspaceSearch.ts rather
 *  than sending every note. */
export interface AIContextConfig {
  currentNote: boolean;
  selection: boolean;
  workspaceSearch: boolean;
  uploadedFiles: AIUploadedFile[];
  pinnedNoteIds: string[];
}

export interface AIUploadedFile {
  id: string;
  name: string;
  content: string;
  truncated: boolean;
}

export const DEFAULT_AI_CONTEXT: AIContextConfig = {
  currentNote: true,
  selection: true,
  workspaceSearch: false,
  uploadedFiles: [],
  pinnedNoteIds: [],
};
