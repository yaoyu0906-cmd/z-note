import { AlignLeft, Wand2, Lightbulb, SpellCheck2, PenLine, Languages } from "lucide-react";
import type { AIQuickAction } from "@/lib/types/ai";

/** "custom" is intentionally excluded — per the panel/toolbar split, free
 *  -form instructions live only in the AI panel's conversation, not as a
 *  second button doing the same job as typing a message there. */
export const TEXT_QUICK_ACTIONS: AIQuickAction[] = [
  "summarize",
  "rewrite",
  "explain",
  "fix-grammar",
  "continue-writing",
  "translate",
];

export const ACTION_ICONS: Record<AIQuickAction, typeof AlignLeft> = {
  summarize: AlignLeft,
  rewrite: Wand2,
  explain: Lightbulb,
  "fix-grammar": SpellCheck2,
  "continue-writing": PenLine,
  translate: Languages,
  custom: Wand2,
};
