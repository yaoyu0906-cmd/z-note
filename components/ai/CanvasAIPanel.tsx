"use client";

import { useState } from "react";
import { Sparkles, X, Loader2, Wand2, LayoutGrid, MessageCircleQuestion, Check } from "lucide-react";
import { complete, streamComplete, type Provider } from "@/lib/ai/providers";
import { friendlyAIError } from "@/lib/ai/errors";
import { AI_MAINTENANCE_MODE, AI_MAINTENANCE_MESSAGE } from "@/lib/ai/maintenance";
import {
  buildGenerateRequest,
  parseGeneratedNotes,
  buildOrganizeRequest,
  parseOrganizeGroups,
  buildExplainRequest,
  extractCanvasContext,
  buildStickyGrid,
  layoutOrganizeGroups,
  type GeneratedNote,
  type OrganizeGroup,
} from "@/lib/ai/canvasAI";
import type { CanvasElement, Point } from "@/lib/canvas/types";
import type { ThinkingLevel } from "@/lib/types/ai";

interface CanvasAIPanelProps {
  provider: Provider;
  apiKey: string | null;
  model: string;
  thinkingLevel?: ThinkingLevel;
  elements: CanvasElement[];
  selectedElements: CanvasElement[];
  viewportCenter: Point;
  addElement: (el: CanvasElement, opts?: { select?: boolean }) => void;
  updateElement: (id: string, patch: Partial<CanvasElement>) => void;
  onClose: () => void;
}

type PanelState =
  | { kind: "idle" }
  | { kind: "loading"; action: "generate" | "organize" | "explain" }
  | { kind: "error"; message: string }
  | { kind: "preview-generate"; notes: GeneratedNote[] }
  | { kind: "preview-organize"; groups: OrganizeGroup[] }
  | { kind: "explain"; text: string; streaming: boolean };

export function CanvasAIPanel({
  provider,
  apiKey,
  model,
  thinkingLevel,
  elements,
  selectedElements,
  viewportCenter,
  addElement,
  updateElement,
  onClose,
}: CanvasAIPanelProps) {
  const [prompt, setPrompt] = useState("");
  const [state, setState] = useState<PanelState>({ kind: "idle" });

  function requireKey(): boolean {
    if (AI_MAINTENANCE_MODE) {
      setState({ kind: "error", message: AI_MAINTENANCE_MESSAGE });
      return false;
    }
    if (!apiKey) {
      setState({ kind: "error", message: friendlyAIError(new Error("no api key")) });
      return false;
    }
    return true;
  }

  async function handleGenerate() {
    if (!requireKey() || !prompt.trim()) return;
    setState({ kind: "loading", action: "generate" });
    try {
      const { system, prompt: p, maxTokens } = buildGenerateRequest(prompt.trim());
      const raw = await complete({ provider, apiKey: apiKey!, model, system, prompt: p, maxTokens, thinkingLevel });
      const notes = parseGeneratedNotes(raw);
      setState({ kind: "preview-generate", notes });
    } catch (err) {
      setState({ kind: "error", message: err instanceof Error && err.message.includes("Couldn't understand") ? err.message : friendlyAIError(err, provider) });
    }
  }

  async function handleOrganize() {
    if (!requireKey()) return;
    const scope = selectedElements.length >= 2 ? selectedElements : elements;
    const items = extractCanvasContext(scope);
    if (items.length < 2) {
      setState({ kind: "error", message: "Add a few notes or text boxes first — there's not enough on the board to organize yet." });
      return;
    }
    setState({ kind: "loading", action: "organize" });
    try {
      const { system, prompt: p, maxTokens } = buildOrganizeRequest(items);
      const raw = await complete({ provider, apiKey: apiKey!, model, system, prompt: p, maxTokens, thinkingLevel });
      const groups = parseOrganizeGroups(raw, items);
      setState({ kind: "preview-organize", groups });
    } catch (err) {
      setState({ kind: "error", message: err instanceof Error && err.message.includes("Couldn't understand") ? err.message : friendlyAIError(err, provider) });
    }
  }

  async function handleExplain() {
    if (!requireKey()) return;
    const items = extractCanvasContext(elements);
    setState({ kind: "explain", text: "", streaming: true });
    try {
      const { system, prompt: p, maxTokens } = buildExplainRequest(items);
      let acc = "";
      for await (const chunk of streamComplete({ provider, apiKey: apiKey!, model, system, prompt: p, maxTokens, thinkingLevel })) {
        acc += chunk;
        setState({ kind: "explain", text: acc, streaming: true });
      }
      setState({ kind: "explain", text: acc, streaming: false });
    } catch (err) {
      setState({ kind: "error", message: friendlyAIError(err, provider) });
    }
  }

  function applyGenerate(notes: GeneratedNote[]) {
    const stickies = buildStickyGrid(notes, viewportCenter);
    stickies.forEach((el) => addElement(el, { select: false }));
    setState({ kind: "idle" });
    setPrompt("");
  }

  function applyOrganize(groups: OrganizeGroup[]) {
    const scope = selectedElements.length >= 2 ? selectedElements : elements;
    const byId = new Map(scope.map((el) => [el.id, el]));
    const { moves, labels } = layoutOrganizeGroups(groups, byId, viewportCenter);
    moves.forEach(({ id, x, y }) => updateElement(id, { x, y }));
    labels.forEach((label) => addElement(label, { select: false }));
    setState({ kind: "idle" });
  }

  return (
    <div className="w-72 shrink-0 border-l border-line dark:border-lineDark bg-white dark:bg-surfaceDark flex flex-col h-full">
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-line dark:border-lineDark">
        <div className="flex items-center gap-1.5 text-sm font-medium text-ink dark:text-inkDark">
          <Sparkles size={14} className="text-accent dark:text-accentDark" />
          Canvas AI
        </div>
        <button onClick={onClose} className="text-graphite hover:text-ink dark:text-graphiteDark dark:hover:text-inkDark">
          <X size={15} />
        </button>
      </div>

      <div className="p-3 space-y-2 border-b border-line dark:border-lineDark">
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Describe what to add — e.g. 'brainstorm launch checklist steps'"
          rows={3}
          className="w-full text-sm rounded border border-line dark:border-lineDark bg-paper dark:bg-paperDark text-ink dark:text-inkDark p-2 resize-none outline-none focus:ring-1 focus:ring-accent"
        />
        <button
          onClick={handleGenerate}
          disabled={!prompt.trim() || state.kind === "loading"}
          className="w-full inline-flex items-center justify-center gap-1.5 text-xs px-2 py-1.5 rounded bg-accent text-white hover:opacity-90 disabled:opacity-40"
        >
          <Wand2 size={13} /> Generate notes
        </button>
      </div>

      <div className="p-3 flex flex-col gap-1.5 border-b border-line dark:border-lineDark">
        <button
          onClick={handleOrganize}
          disabled={state.kind === "loading"}
          className="flex items-center gap-2 text-sm px-2 py-1.5 rounded hover:bg-accentSoft dark:hover:bg-accentSoftDark text-ink dark:text-inkDark disabled:opacity-40"
        >
          <LayoutGrid size={14} /> Organize {selectedElements.length >= 2 ? "selection" : "board"}
        </button>
        <button
          onClick={handleExplain}
          disabled={state.kind === "loading"}
          className="flex items-center gap-2 text-sm px-2 py-1.5 rounded hover:bg-accentSoft dark:hover:bg-accentSoftDark text-ink dark:text-inkDark disabled:opacity-40"
        >
          <MessageCircleQuestion size={14} /> Explain this board
        </button>
      </div>

      <div className="flex-1 overflow-y-auto zn-scroll p-3">
        {state.kind === "loading" && (
          <div className="flex items-center gap-2 text-xs text-graphite dark:text-graphiteDark">
            <Loader2 size={13} className="animate-spin" /> Thinking…
          </div>
        )}

        {state.kind === "error" && <p className="text-xs text-red-600 dark:text-red-400">{state.message}</p>}

        {state.kind === "preview-generate" && (
          <div className="space-y-2">
            <p className="text-xs text-graphite dark:text-graphiteDark">{state.notes.length} sticky notes:</p>
            <ul className="space-y-1 max-h-48 overflow-y-auto zn-scroll">
              {state.notes.map((n, i) => (
                <li key={i} className="text-xs text-ink dark:text-inkDark bg-accentSoft/40 dark:bg-accentSoftDark/30 rounded px-2 py-1">
                  {n.text}
                </li>
              ))}
            </ul>
            <div className="flex gap-1.5">
              <button
                onClick={() => applyGenerate(state.notes)}
                className="flex-1 inline-flex items-center justify-center gap-1 text-xs px-2 py-1.5 rounded bg-accent text-white"
              >
                <Check size={12} /> Add to board
              </button>
              <button
                onClick={() => setState({ kind: "idle" })}
                className="text-xs px-2 py-1.5 rounded border border-line dark:border-lineDark text-ink dark:text-inkDark"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {state.kind === "preview-organize" && (
          <div className="space-y-2">
            <p className="text-xs text-graphite dark:text-graphiteDark">{state.groups.length} groups:</p>
            <ul className="space-y-1.5 max-h-56 overflow-y-auto zn-scroll">
              {state.groups.map((g, i) => (
                <li key={i} className="text-xs">
                  <span className="font-medium text-ink dark:text-inkDark">{g.label}</span>
                  <span className="text-graphite dark:text-graphiteDark"> — {g.ids.length} item{g.ids.length === 1 ? "" : "s"}</span>
                </li>
              ))}
            </ul>
            <div className="flex gap-1.5">
              <button
                onClick={() => applyOrganize(state.groups)}
                className="flex-1 inline-flex items-center justify-center gap-1 text-xs px-2 py-1.5 rounded bg-accent text-white"
              >
                <Check size={12} /> Apply layout
              </button>
              <button
                onClick={() => setState({ kind: "idle" })}
                className="text-xs px-2 py-1.5 rounded border border-line dark:border-lineDark text-ink dark:text-inkDark"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {state.kind === "explain" && (
          <p className="text-sm text-ink dark:text-inkDark whitespace-pre-wrap leading-relaxed">
            {state.text}
            {state.streaming && <Loader2 size={12} className="inline-block animate-spin ml-1 align-middle" />}
          </p>
        )}

        {state.kind === "idle" && (
          <p className="text-xs text-graphite dark:text-graphiteDark">
            Generate adds sticky notes from a prompt. Organize groups and lays out what's already on
            the board. Explain summarizes it in plain language — nothing here changes the board
            until you approve it.
          </p>
        )}
      </div>
    </div>
  );
}
