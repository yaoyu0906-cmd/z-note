"use client";

import { useEffect, useRef, useState } from "react";
import { Bot, X, Send, Paperclip, FileText, Download, Upload, Trash2, Loader2, Square } from "lucide-react";
import {
  useAIConversationStore,
  conversationToMarkdown,
  conversationFromMarkdown,
} from "@/lib/store/useAIConversationStore";
import { useSettingsStore } from "@/lib/store/useSettingsStore";
import { useApiKeyStore } from "@/lib/store/useApiKeyStore";
import { useTabsStore } from "@/lib/store/useTabsStore";
import { useAIEditorBridge } from "@/lib/store/useAIEditorBridge";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { streamComplete, DEFAULT_MODELS, type Provider } from "@/lib/ai/providers";
import { friendlyAIError } from "@/lib/ai/errors";
import { AI_MAINTENANCE_MODE, AI_MAINTENANCE_MESSAGE } from "@/lib/ai/maintenance";
import { searchWorkspaceNotes } from "@/lib/ai/workspaceSearch";
import type { ThinkingLevel } from "@/lib/types/ai";

const MAX_UPLOAD_CHARS = 20000;

interface AIPanelProps {
  onClose: () => void;
  /** Pre-filled and auto-sent when opened from the home page's "Ask AI
   *  anything" entry (see components/ai/AIChatEntry.tsx). */
  initialPrompt?: string;
}

export function AIPanel({ onClose, initialPrompt }: AIPanelProps) {
  const [input, setInput] = useState("");
  const [searching, setSearching] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const sentInitialRef = useRef(false);

  const messages = useAIConversationStore((s) => s.messages);
  const context = useAIConversationStore((s) => s.context);
  const addMessage = useAIConversationStore((s) => s.addMessage);
  const updateMessage = useAIConversationStore((s) => s.updateMessage);
  const clearConversation = useAIConversationStore((s) => s.clear);
  const setContext = useAIConversationStore((s) => s.setContext);
  const addUploadedFile = useAIConversationStore((s) => s.addUploadedFile);
  const removeUploadedFile = useAIConversationStore((s) => s.removeUploadedFile);

  const provider = useSettingsStore((s) => s.activeProvider);
  const setActiveProvider = useSettingsStore((s) => s.setActiveProvider);
  const selectedModels = useSettingsStore((s) => s.selectedModels);
  const setModel = useSettingsStore((s) => s.setModel);
  const thinkingLevels = useSettingsStore((s) => s.thinkingLevels);
  const setThinkingLevel = useSettingsStore((s) => s.setThinkingLevel);
  const workspaceSearchAllowed = useSettingsStore((s) => s.aiWorkspaceSearchAllowed);
  const excludedFolders = useSettingsStore((s) => s.aiExcludedSearchFolders);
  const apiKey = useApiKeyStore((s) => s.keys[provider]) ?? null;

  const activeTabId = useTabsStore((s) => s.activeTabByPane.primary);
  const bridgeTarget = useAIEditorBridge((s) => (activeTabId ? s.targets[activeTabId] : undefined));
  const allNotes = useWorkspaceStore((s) => s.notes);

  const hasSelection = bridgeTarget?.getSelection().hasSelection ?? false;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages]);

  useEffect(() => {
    if (initialPrompt && !sentInitialRef.current) {
      sentInitialRef.current = true;
      void handleSend(initialPrompt);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleFileChosen(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const text = await file.text();
    const truncated = text.length > MAX_UPLOAD_CHARS;
    addUploadedFile({
      id: crypto.randomUUID(),
      name: file.name,
      content: truncated ? text.slice(0, MAX_UPLOAD_CHARS) : text,
      truncated,
    });
  }

  function handleExport() {
    const md = conversationToMarkdown(messages);
    const blob = new Blob([md], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ai-conversation-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const text = await file.text();
    const imported = conversationFromMarkdown(text);
    if (imported.length > 0) useAIConversationStore.setState({ messages: imported });
  }

  async function buildContextBlocks(userQuery: string): Promise<string> {
    const blocks: string[] = [];

    if (context.currentNote && bridgeTarget) {
      const text = bridgeTarget.getWholeText();
      if (text.trim()) blocks.push(`Current note:\n${text.slice(0, 6000)}`);
    }
    if (context.selection && hasSelection && bridgeTarget) {
      blocks.push(`Selected text:\n${bridgeTarget.getSelection().text}`);
    }
    for (const file of context.uploadedFiles) {
      blocks.push(`Uploaded file "${file.name}"${file.truncated ? " (truncated)" : ""}:\n${file.content}`);
    }
    if (context.workspaceSearch && workspaceSearchAllowed) {
      setSearching(true);
      try {
        const { hits, scannedCount } = await searchWorkspaceNotes(userQuery, allNotes, { excludedFolders });
        if (hits.length > 0) {
          blocks.push(
            `Relevant notes from the workspace (searched ${scannedCount} notes):\n` +
              hits.map((h) => `- "${h.title}": ${h.snippet}`).join("\n")
          );
        }
      } finally {
        setSearching(false);
      }
    }

    if (blocks.length === 0) return "";
    return "Context that may help answer the question below. Only use what's actually relevant — ignore the rest.\n\n" + blocks.join("\n\n---\n\n");
  }

  async function handleSend(overrideText?: string) {
    const text = (overrideText ?? input).trim();
    if (!text || streaming) return;
    if (AI_MAINTENANCE_MODE) {
      // Keep what was typed (or the prompt sent from the home page) so
      // nothing is lost while AI is switched off.
      if (overrideText) setInput(overrideText);
      setError(AI_MAINTENANCE_MESSAGE);
      return;
    }
    if (!apiKey) {
      setError(friendlyAIError(new Error("no api key")));
      return;
    }

    setInput("");
    setError(null);
    const userMessage = { id: crypto.randomUUID(), role: "user" as const, content: text, createdAt: new Date().toISOString() };
    addMessage(userMessage);

    const contextBlock = await buildContextBlocks(text);
    const system =
      "You are the AI assistant built into Z-Note, a notes app. Be direct, concise, and genuinely " +
      "helpful — skip filler like restating the question. If context is provided, use it when it's " +
      "actually relevant to the question; if it isn't relevant, just answer normally rather than " +
      "forcing a connection to it, and never claim to know something that isn't in the context or " +
      "your own knowledge." +
      (contextBlock ? `\n\n${contextBlock}` : "");

    const history = messages.map((m) => ({ role: m.role, content: m.content }));

    const assistantId = crypto.randomUUID();
    addMessage({ id: assistantId, role: "assistant", content: "", streaming: true, createdAt: new Date().toISOString() });

    const controller = new AbortController();
    abortRef.current = controller;
    setStreaming(true);
    try {
      let acc = "";
      for await (const chunk of streamComplete({
        provider,
        apiKey,
        model: selectedModels[provider],
        system,
        prompt: text,
        history,
        maxTokens: 1500,
        thinkingLevel: thinkingLevels[provider],
        signal: controller.signal,
      })) {
        acc += chunk;
        updateMessage(assistantId, acc, true);
      }
      updateMessage(assistantId, acc, false);
    } catch (err) {
      updateMessage(assistantId, friendlyAIError(err, provider), false);
    } finally {
      setStreaming(false);
    }
  }

  function handleStop() {
    abortRef.current?.abort();
    setStreaming(false);
  }

  return (
    <div className="w-96 shrink-0 border-l border-line dark:border-lineDark bg-white dark:bg-surfaceDark flex flex-col h-full">
      <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-line dark:border-lineDark">
        <div className="flex items-center gap-1.5 text-sm font-medium text-ink dark:text-inkDark shrink-0">
          <Bot size={15} className="text-accent dark:text-accentDark" />
          AI Assistant
        </div>
        <div className="flex items-center gap-1 min-w-0">
          <select
            value={provider}
            onChange={(e) => setActiveProvider(e.target.value as Provider)}
            title="Provider"
            className="text-[11px] border border-line dark:border-lineDark rounded px-1 py-0.5 bg-white dark:bg-surfaceDark text-ink dark:text-inkDark min-w-0 max-w-[64px]"
          >
            {(["openai", "anthropic", "gemini"] as Provider[]).map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
          <select
            value={selectedModels[provider]}
            onChange={(e) => setModel(provider, e.target.value)}
            title={selectedModels[provider]}
            className="text-[11px] border border-line dark:border-lineDark rounded px-1 py-0.5 bg-white dark:bg-surfaceDark text-ink dark:text-inkDark min-w-0 max-w-[84px]"
          >
            {DEFAULT_MODELS[provider].map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
          <select
            value={thinkingLevels[provider]}
            onChange={(e) => setThinkingLevel(provider, e.target.value as ThinkingLevel)}
            title="Thinking level"
            className="text-[11px] border border-line dark:border-lineDark rounded px-1 py-0.5 bg-white dark:bg-surfaceDark text-ink dark:text-inkDark min-w-0 max-w-[56px]"
          >
            <option value="off">Off</option>
            <option value="low">Low</option>
            <option value="medium">Med</option>
            <option value="high">High</option>
          </select>
          <button onClick={onClose} className="ml-1 shrink-0 text-graphite hover:text-ink dark:text-graphiteDark dark:hover:text-inkDark">
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-line dark:border-lineDark">
        <ContextChip
          label="This note"
          active={context.currentNote}
          disabled={!bridgeTarget}
          onClick={() => setContext({ currentNote: !context.currentNote })}
        />
        <ContextChip
          label="Selection"
          active={context.selection}
          disabled={!hasSelection}
          onClick={() => setContext({ selection: !context.selection })}
        />
        {workspaceSearchAllowed && (
          <ContextChip
            label="My notes"
            active={context.workspaceSearch}
            onClick={() => setContext({ workspaceSearch: !context.workspaceSearch })}
          />
        )}
        <button
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded border border-dashed border-line dark:border-lineDark text-graphite dark:text-graphiteDark hover:border-accent dark:hover:border-accentDark"
        >
          <Paperclip size={11} /> Attach
        </button>
        <input ref={fileInputRef} type="file" accept="text/*,.md,.txt,.json,.csv" onChange={handleFileChosen} className="hidden" />
      </div>

      {context.uploadedFiles.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-3 py-1.5 border-b border-line dark:border-lineDark">
          {context.uploadedFiles.map((f) => (
            <span key={f.id} className="inline-flex items-center gap-1 text-[11px] bg-accentSoft dark:bg-accentSoftDark text-accent dark:text-accentDark rounded px-1.5 py-0.5">
              <FileText size={10} /> {f.name}
              <button onClick={() => removeUploadedFile(f.id)} className="ml-0.5 hover:opacity-70">
                <X size={10} />
              </button>
            </span>
          ))}
        </div>
      )}

      <div ref={scrollRef} className="flex-1 overflow-y-auto zn-scroll px-3 py-3 space-y-3">
        {messages.length === 0 && (
          <p className="text-xs text-graphite dark:text-graphiteDark">
            Ask anything — questions about this note, a request to draft something, or turn on "My
            notes" to search across your workspace. Nothing here changes a note unless you say so.
          </p>
        )}
        {messages.map((m) => (
          <div key={m.id} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
            <div
              className={
                m.role === "user"
                  ? "max-w-[85%] rounded-lg bg-accent text-white text-sm px-3 py-2 whitespace-pre-wrap"
                  : "max-w-[90%] rounded-lg bg-paper dark:bg-paperDark border border-line dark:border-lineDark text-ink dark:text-inkDark text-sm px-3 py-2 whitespace-pre-wrap"
              }
            >
              {m.content || (m.streaming ? <Loader2 size={13} className="animate-spin" /> : "")}
            </div>
          </div>
        ))}
        {searching && (
          <p className="text-[11px] text-graphite dark:text-graphiteDark flex items-center gap-1">
            <Loader2 size={11} className="animate-spin" /> Searching your notes…
          </p>
        )}
        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      </div>

      <div className="border-t border-line dark:border-lineDark p-2.5">
        <div className="flex items-end gap-1.5">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="Message the assistant…"
            rows={2}
            className="flex-1 text-sm rounded border border-line dark:border-lineDark bg-paper dark:bg-paperDark text-ink dark:text-inkDark p-2 resize-none outline-none focus:ring-1 focus:ring-accent"
          />
          {streaming ? (
            <button onClick={handleStop} className="inline-flex items-center justify-center h-8 w-8 rounded bg-graphite text-white shrink-0">
              <Square size={13} />
            </button>
          ) : (
            <button
              onClick={() => handleSend()}
              disabled={!input.trim()}
              className="inline-flex items-center justify-center h-8 w-8 rounded bg-accent text-white disabled:opacity-40 shrink-0"
            >
              <Send size={13} />
            </button>
          )}
        </div>
        <div className="flex items-center justify-between mt-1.5">
          <div className="flex items-center gap-2">
            <button onClick={handleExport} disabled={messages.length === 0} className="text-[11px] inline-flex items-center gap-1 text-graphite dark:text-graphiteDark hover:text-ink dark:hover:text-inkDark disabled:opacity-40">
              <Download size={11} /> Export
            </button>
            <button onClick={() => importInputRef.current?.click()} className="text-[11px] inline-flex items-center gap-1 text-graphite dark:text-graphiteDark hover:text-ink dark:hover:text-inkDark">
              <Upload size={11} /> Import
            </button>
            <input ref={importInputRef} type="file" accept=".md,text/markdown" onChange={handleImport} className="hidden" />
          </div>
          <button onClick={clearConversation} disabled={messages.length === 0} className="text-[11px] inline-flex items-center gap-1 text-graphite dark:text-graphiteDark hover:text-red-600 dark:hover:text-red-400 disabled:opacity-40">
            <Trash2 size={11} /> Clear
          </button>
        </div>
      </div>
    </div>
  );
}

function ContextChip({ label, active, disabled, onClick }: { label: string; active: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`text-[11px] px-2 py-1 rounded border disabled:opacity-40 ${
        active
          ? "border-accent bg-accentSoft text-accent dark:bg-accentSoftDark dark:text-accentDark"
          : "border-line dark:border-lineDark text-graphite dark:text-graphiteDark hover:border-accent dark:hover:border-accentDark"
      }`}
    >
      {label}
    </button>
  );
}
