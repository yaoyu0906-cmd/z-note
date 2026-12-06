"use client";

import { useSettingsStore } from "@/lib/store/useSettingsStore";
import { ApiKeySettings } from "@/components/settings/ApiKeySettings";
import { DEFAULT_MODELS, type Provider } from "@/lib/ai/providers";
import type { AIFeatureFlags, ThinkingLevel } from "@/lib/types/ai";

const FEATURE_LABELS: Record<keyof AIFeatureFlags, string> = {
  chat: "AI Chat",
  inline: "Inline AI",
  slashCommands: "Slash Commands",
  autocomplete: "Autocomplete (ghost text)",
  quickActions: "Quick Actions",
};

const THINKING_LABELS: Record<ThinkingLevel, string> = {
  off: "Off",
  low: "Low",
  medium: "Medium",
  high: "High",
};

const PROVIDERS: Provider[] = ["openai", "anthropic", "gemini"];

export function AISettings() {
  const flags = useSettingsStore((s) => s.aiFeatureFlags);
  const toggleFlag = useSettingsStore((s) => s.toggleAIFeature);
  const selectedModels = useSettingsStore((s) => s.selectedModels);
  const setModel = useSettingsStore((s) => s.setModel);
  const thinkingLevels = useSettingsStore((s) => s.thinkingLevels);
  const setThinkingLevel = useSettingsStore((s) => s.setThinkingLevel);
  const workspaceSearchAllowed = useSettingsStore((s) => s.aiWorkspaceSearchAllowed);
  const setWorkspaceSearchAllowed = useSettingsStore((s) => s.setAIWorkspaceSearchAllowed);
  const quickActionsProvider = useSettingsStore((s) => s.quickActionsProvider);
  const setQuickActionsProvider = useSettingsStore((s) => s.setQuickActionsProvider);
  const quickActionsModels = useSettingsStore((s) => s.quickActionsModels);
  const setQuickActionsModel = useSettingsStore((s) => s.setQuickActionsModel);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-sm font-semibold text-ink dark:text-inkDark mb-1">AI features</h2>
        <p className="text-xs text-graphite dark:text-graphiteDark mb-3">
          Each surface can be turned off independently — AI should feel optional, not intrusive.
        </p>
        <div className="space-y-2">
          {(Object.keys(FEATURE_LABELS) as (keyof AIFeatureFlags)[]).map((key) => (
            <label key={key} className="flex items-center justify-between text-sm">
              <span className="text-ink dark:text-inkDark">{FEATURE_LABELS[key]}</span>
              <input
                type="checkbox"
                checked={flags[key]}
                onChange={() => toggleFlag(key)}
                className="h-4 w-4 accent-accent"
              />
            </label>
          ))}
          <label className="flex items-center justify-between text-sm pt-1 border-t border-line dark:border-lineDark">
            <span className="text-ink dark:text-inkDark">
              Let the AI panel search my notes
              <span className="block text-xs text-graphite dark:text-graphiteDark font-normal">
                Only when explicitly asked in a conversation — never automatically.
              </span>
            </span>
            <input
              type="checkbox"
              checked={workspaceSearchAllowed}
              onChange={(e) => setWorkspaceSearchAllowed(e.target.checked)}
              className="h-4 w-4 accent-accent shrink-0 ml-3"
            />
          </label>
        </div>
      </div>

      <div>
        <h2 className="text-sm font-semibold text-ink dark:text-inkDark mb-1">Thinking level</h2>
        <p className="text-xs text-graphite dark:text-graphiteDark mb-3">
          Lets slower, more deliberate reasoning trade off against speed on
          models that support it. Leave "Off" for models that don't.
        </p>
        <div className="space-y-2">
          {PROVIDERS.map((provider) => (
            <div key={provider} className="flex items-center justify-between text-sm">
              <span className="text-ink dark:text-inkDark capitalize">{labelFor(provider)}</span>
              <select
                value={thinkingLevels[provider]}
                onChange={(e) => setThinkingLevel(provider, e.target.value as ThinkingLevel)}
                className="text-xs border border-line dark:border-lineDark rounded px-1.5 py-1 bg-white dark:bg-surfaceDark text-ink dark:text-inkDark"
              >
                {(Object.keys(THINKING_LABELS) as ThinkingLevel[]).map((level) => (
                  <option key={level} value={level}>
                    {THINKING_LABELS[level]}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      </div>

      <div>
        <h2 className="text-sm font-semibold text-ink dark:text-inkDark mb-1">Quick Actions model</h2>
        <p className="text-xs text-graphite dark:text-graphiteDark mb-3">
          Used for Summarize, Rewrite, Explain, Fix Grammar, Continue Writing, and Translate — from
          the TopBar's Sparkles menu and the floating selection toolbar. Independent from the AI
          Assistant panel's model below.
        </p>
        <div className="flex items-center gap-2">
          <select
            value={quickActionsProvider}
            onChange={(e) => setQuickActionsProvider(e.target.value as Provider)}
            className="text-xs border border-line dark:border-lineDark rounded px-1.5 py-1 bg-white dark:bg-surfaceDark text-ink dark:text-inkDark"
          >
            {PROVIDERS.map((provider) => (
              <option key={provider} value={provider}>
                {labelFor(provider)}
              </option>
            ))}
          </select>
          <select
            value={quickActionsModels[quickActionsProvider]}
            onChange={(e) => setQuickActionsModel(quickActionsProvider, e.target.value)}
            className="text-xs border border-line dark:border-lineDark rounded px-1.5 py-1 bg-white dark:bg-surfaceDark text-ink dark:text-inkDark"
          >
            {DEFAULT_MODELS[quickActionsProvider].map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <h2 className="text-sm font-semibold text-ink dark:text-inkDark mb-1">Providers &amp; keys</h2>
        <p className="text-xs text-graphite dark:text-graphiteDark mb-3">
          Bring your own key — encrypted client-side, stored on this device
          by default.
        </p>
        <ApiKeySettings selectedModels={selectedModels} onModelChange={setModel} />
      </div>
    </div>
  );
}

function labelFor(provider: Provider): string {
  return provider === "openai" ? "OpenAI" : provider === "anthropic" ? "Anthropic" : "Gemini";
}
