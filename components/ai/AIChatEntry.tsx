"use client";

import { useState } from "react";
import { Input, Button } from "@/components/ui";
import { useSettingsStore } from "@/lib/store/useSettingsStore";
import { useUIStore } from "@/lib/store/useUIStore";

export function AIChatEntry() {
  const [prompt, setPrompt] = useState("");
  const chatEnabled = useSettingsStore((s) => s.aiFeatureFlags.chat);
  const askAI = useUIStore((s) => s.askAI);

  if (!chatEnabled) return null;

  function handleAsk() {
    if (!prompt.trim()) return;
    askAI(prompt.trim());
    setPrompt("");
  }

  return (
    <div className="rounded-md border border-line dark:border-lineDark bg-white dark:bg-surfaceDark p-3">
      <p className="text-xs text-graphite dark:text-graphiteDark mb-2">Ask AI anything about your notes</p>
      <div className="flex gap-2">
        <Input
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleAsk()}
          placeholder="Summarize my week, find related notes, draft an outline…"
        />
        <Button size="md" onClick={handleAsk} disabled={!prompt.trim()}>
          Ask
        </Button>
      </div>
    </div>
  );
}
