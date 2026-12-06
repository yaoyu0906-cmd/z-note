"use client";

import { Loader2, Sparkles, X, Copy, Check } from "lucide-react";
import { useState } from "react";
import { QUICK_ACTION_LABELS } from "@/lib/types/ai";
import type { AIApplyMode } from "@/lib/store/useAIEditorBridge";
import type { QuickActionRunnerState } from "@/lib/ai/useQuickActionRunner";

export interface ApplyOption {
  mode: AIApplyMode;
  label: string;
}

interface AIActionResultPanelProps {
  state: QuickActionRunnerState;
  applyOptions: ApplyOption[];
  onApply: (mode: AIApplyMode) => void;
  onDiscard: () => void;
  className?: string;
}

export function AIActionResultPanel({ state, applyOptions, onApply, onDiscard, className = "" }: AIActionResultPanelProps) {
  const [copied, setCopied] = useState(false);

  if (state.status === "idle") return null;

  async function handleCopy() {
    await navigator.clipboard.writeText(state.result);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div
      className={`w-80 rounded-md border border-line dark:border-lineDark bg-white dark:bg-surfaceDark shadow-lg overflow-hidden ${className}`}
    >
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-line dark:border-lineDark bg-accentSoft/40 dark:bg-accentSoftDark/40">
        <div className="flex items-center gap-1.5 text-xs font-medium text-ink dark:text-inkDark">
          <Sparkles size={12} className="text-accent dark:text-accentDark" />
          {state.action ? QUICK_ACTION_LABELS[state.action] : "AI"}
          {state.status === "running" && <Loader2 size={12} className="animate-spin text-graphite dark:text-graphiteDark" />}
        </div>
        <button
          onClick={onDiscard}
          aria-label="Discard"
          className="text-graphite hover:text-ink dark:text-graphiteDark dark:hover:text-inkDark"
        >
          <X size={13} />
        </button>
      </div>

      <div className="max-h-64 overflow-y-auto zn-scroll px-3 py-2">
        {state.status === "error" ? (
          <p className="text-xs text-red-600 dark:text-red-400">{state.error}</p>
        ) : (
          <p className="text-sm text-ink dark:text-inkDark whitespace-pre-wrap leading-relaxed">
            {state.result || <span className="text-graphite dark:text-graphiteDark">Thinking…</span>}
          </p>
        )}
      </div>

      {state.status === "done" && (
        <div className="flex items-center gap-1.5 px-3 py-2 border-t border-line dark:border-lineDark">
          <button
            onClick={handleCopy}
            className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded border border-line dark:border-lineDark text-ink dark:text-inkDark hover:bg-accentSoft dark:hover:bg-accentSoftDark"
          >
            {copied ? <Check size={12} /> : <Copy size={12} />}
            {copied ? "Copied" : "Copy"}
          </button>
          {applyOptions.map((opt) => (
            <button
              key={opt.mode}
              onClick={() => onApply(opt.mode)}
              className="text-xs px-2 py-1 rounded bg-accent text-white hover:opacity-90 dark:bg-accentSoftDark dark:text-accentDark"
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
