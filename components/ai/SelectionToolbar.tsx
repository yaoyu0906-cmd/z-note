"use client";

import { useEffect, useRef, useState } from "react";
import { QuickActionButtons } from "@/components/ai/QuickActionButtons";
import type { ApplyOption } from "@/components/ai/AIActionResultPanel";
import type { AIApplyMode } from "@/lib/store/useAIEditorBridge";
import type { AIQuickAction, ThinkingLevel } from "@/lib/types/ai";
import type { Provider } from "@/lib/ai/providers";

interface SelectionToolbarProps {
  anchorRect: DOMRect | null;
  provider: Provider;
  apiKey: string | null;
  model: string;
  thinkingLevel?: ThinkingLevel;
  selectedText: string;
  onApply: (mode: AIApplyMode, result: string) => void;
  onClose: () => void;
}

export function SelectionToolbar({
  anchorRect,
  provider,
  apiKey,
  model,
  thinkingLevel,
  selectedText,
  onApply,
  onClose,
}: SelectionToolbarProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState(false); // stays open while a result panel is showing, even if the DOM selection collapses when focus moves to a button

  useEffect(() => {
    function handlePointerDown(e: PointerEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKey);
    };
  }, [onClose]);

  if (!anchorRect || (!selectedText.trim() && !pinned)) return null;

  const top = Math.max(8, anchorRect.top - 44);
  const left = Math.min(Math.max(8, anchorRect.left), window.innerWidth - 300);

  return (
    <div
      ref={ref}
      className="fixed z-30 rounded-md border border-line dark:border-lineDark bg-white dark:bg-surfaceDark shadow-lg px-1 py-1"
      style={{ top, left }}
    >
      <QuickActionButtons
        layout="row"
        provider={provider}
        apiKey={apiKey}
        model={model}
        thinkingLevel={thinkingLevel}
        getInput={() => selectedText}
        applyOptionsFor={(action) => applyOptionsFor(action)}
        onApply={(mode, result) => {
          setPinned(false);
          onApply(mode, result);
        }}
        onActiveChange={setPinned}
      />
    </div>
  );
}

export function applyOptionsFor(action: AIQuickAction): ApplyOption[] {
  const isEdit = action === "rewrite" || action === "fix-grammar" || action === "translate";
  return isEdit
    ? [
        { mode: "insert-below", label: "Insert below" },
        { mode: "replace", label: "Replace" },
      ]
    : [{ mode: "insert-below", label: "Insert below" }];
}
