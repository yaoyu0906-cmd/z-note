"use client";

import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { TEXT_QUICK_ACTIONS, ACTION_ICONS } from "@/lib/ai/quickActionList";
import { QUICK_ACTION_LABELS, type AIQuickAction } from "@/lib/types/ai";
import { useQuickActionRunner } from "@/lib/ai/useQuickActionRunner";
import { AIActionResultPanel, type ApplyOption } from "@/components/ai/AIActionResultPanel";
import { useSettingsStore } from "@/lib/store/useSettingsStore";
import type { AIApplyMode } from "@/lib/store/useAIEditorBridge";
import type { Provider } from "@/lib/ai/providers";
import type { ThinkingLevel } from "@/lib/types/ai";

interface QuickActionButtonsProps {
  provider: Provider;
  apiKey: string | null;
  model: string;
  thinkingLevel?: ThinkingLevel;
  layout: "row" | "list";
  getInput: (action: AIQuickAction) => string;
  applyOptionsFor: (action: AIQuickAction) => ApplyOption[];
  onApply: (mode: AIApplyMode, result: string) => void;
  /** Called once a result panel opens/closes, so a floating parent (the
   *  selection toolbar) can reposition or stay put on outside-clicks. */
  onActiveChange?: (active: boolean) => void;
}

export function QuickActionButtons({
  provider,
  apiKey,
  model,
  thinkingLevel,
  layout,
  getInput,
  applyOptionsFor,
  onApply,
  onActiveChange,
}: QuickActionButtonsProps) {
  const [pendingTranslate, setPendingTranslate] = useState(false);
  const [language, setLanguage] = useState("");
  const lastLanguage = useSettingsStore((s) => s.lastTranslateLanguage);
  const setLastLanguage = useSettingsStore((s) => s.setLastTranslateLanguage);
  const { state, run, reset } = useQuickActionRunner({ provider, apiKey, model, thinkingLevel });

  function handleClick(action: AIQuickAction) {
    if (action === "translate") {
      setLanguage(lastLanguage || "");
      setPendingTranslate(true);
      onActiveChange?.(true);
      return;
    }
    onActiveChange?.(true);
    run(action, getInput(action));
  }

  function runTranslate() {
    if (!language.trim()) return;
    setLastLanguage(language.trim());
    setPendingTranslate(false);
    run("translate", getInput("translate"), { targetLanguage: language.trim() });
  }

  function handleDiscard() {
    reset();
    setPendingTranslate(false);
    onActiveChange?.(false);
  }

  const triggerClass =
    layout === "row"
      ? "inline-flex items-center justify-center h-7 w-7 rounded hover:bg-accentSoft dark:hover:bg-accentSoftDark text-graphite dark:text-graphiteDark hover:text-ink dark:hover:text-inkDark"
      : "flex items-center gap-2 w-full px-2.5 py-1.5 text-sm rounded hover:bg-accentSoft dark:hover:bg-accentSoftDark text-ink dark:text-inkDark text-left";

  return (
    <div className="relative">
      <div className={layout === "row" ? "flex items-center gap-0.5" : "flex flex-col gap-0.5"}>
        {TEXT_QUICK_ACTIONS.map((action) => {
          const Icon = ACTION_ICONS[action];
          return (
            <button key={action} className={triggerClass} title={QUICK_ACTION_LABELS[action]} onClick={() => handleClick(action)}>
              <Icon size={layout === "row" ? 14 : 14} />
              {layout === "list" && QUICK_ACTION_LABELS[action]}
            </button>
          );
        })}
      </div>

      {pendingTranslate && (
        <div className="absolute z-20 top-full mt-1 left-0 flex items-center gap-1 p-1.5 rounded-md border border-line dark:border-lineDark bg-white dark:bg-surfaceDark shadow-lg">
          <input
            autoFocus
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") runTranslate();
              if (e.key === "Escape") handleDiscard();
            }}
            placeholder="Target language…"
            className="text-xs px-2 py-1 rounded border border-line dark:border-lineDark bg-white dark:bg-surfaceDark text-ink dark:text-inkDark w-36"
          />
          <button
            onClick={runTranslate}
            disabled={!language.trim()}
            className="inline-flex items-center justify-center h-6 w-6 rounded bg-accent text-white disabled:opacity-40"
          >
            <ArrowRight size={12} />
          </button>
        </div>
      )}

      {state.status !== "idle" && (
        <div className="absolute z-20 top-full mt-1 left-0">
          <AIActionResultPanel
            state={state}
            applyOptions={state.status === "done" ? applyOptionsFor(state.action!) : []}
            onApply={(mode) => {
              onApply(mode, state.result);
              reset();
              onActiveChange?.(false);
            }}
            onDiscard={handleDiscard}
          />
        </div>
      )}
    </div>
  );
}
