/**
 * Direct client -> provider calls. No backend involved, so $0 inference
 * infra cost — the user's own key pays for their own usage.
 *
 * IMPORTANT gotcha: Anthropic's API blocks browser-origin requests by
 * default (CORS). You must send the `anthropic-dangerous-direct-browser-access: true`
 * header, and users should know direct browser calls are officially
 * intended for local/dev use — for a public production app, check
 * Anthropic's current CORS guidance before relying on this in prod.
 */

import { AIMaintenanceError, ProviderHttpError, ProviderResponseError } from "@/lib/ai/errors";
import { AI_MAINTENANCE_MODE } from "@/lib/ai/maintenance";
import type { ThinkingLevel } from "@/lib/types/ai";

export type Provider = "openai" | "anthropic" | "gemini";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface CompletionRequest {
  provider: Provider;
  apiKey: string;
  model: string;
  prompt: string;
  system?: string;
  /** Prior turns for a real multi-turn conversation (the AI panel) — kept
   *  optional since one-shot callers (quick actions, ghost text, Canvas
   *  AI) never need it. Excludes `prompt`, which is always the latest
   *  user turn. */
  history?: ChatTurn[];
  maxTokens?: number;
  thinkingLevel?: ThinkingLevel;
  signal?: AbortSignal;
}

export const DEFAULT_MODELS: Record<Provider, string[]> = {
  openai: ["gpt-4o", "gpt-4o-mini"],
  anthropic: ["claude-sonnet-4-6", "claude-haiku-4-5"],
  // Google retires Gemini model generations aggressively, so this points
  // at Google's own "-latest" aliases rather than a dated model id (see
  // GEMINI_THINKING_HEADROOM below for the other half of this story).
  // Flash leads the list deliberately: "-pro-latest" currently resolves
  // to a Gemini 3.x Pro *preview* model that is widely reported (Google's
  // own dev forum, multiple SDK trackers) to intermittently return
  // 500/503 "high demand" errors and empty completions under normal
  // request shapes — the exact symptoms this app was hitting — while the
  // same requests against "-flash-latest" work reliably. Pro stays
  // available as a manual choice in Settings → AI, it just isn't the
  // default until Google's Pro preview stabilizes.
  gemini: ["gemini-flash-latest", "gemini-pro-latest"],
};

/** Rough token budget per thinking level, shared across providers that
 *  expose a numeric reasoning budget (Anthropic, Gemini). "off" is
 *  handled by each provider function directly (omits the param). */
const THINKING_BUDGETS: Record<Exclude<ThinkingLevel, "off">, number> = {
  low: 1024,
  medium: 4096,
  high: 10000,
};

async function assertOk(res: Response, provider: Provider): Promise<void> {
  if (res.ok) return;
  const label = provider[0].toUpperCase() + provider.slice(1);
  let detail = "";
  try {
    detail = await res.text();
  } catch {
    // ignore — status code alone is enough for the friendly mapper
  }
  throw new ProviderHttpError(res.status, `${label} error ${res.status}: ${detail}`);
}

export async function complete(req: CompletionRequest): Promise<string> {
  if (AI_MAINTENANCE_MODE) throw new AIMaintenanceError();
  switch (req.provider) {
    case "openai":
      return completeOpenAI(req);
    case "anthropic":
      return completeAnthropic(req);
    case "gemini":
      return completeGemini(req);
  }
}

/** Streams plain text chunks as they arrive — used anywhere the result
 *  should feel like GitHub Copilot's inline streaming (CLAUDE.md §6):
 *  the AI panel's assistant replies and the selection toolbar's
 *  transformations. Ghost text stays on the non-streaming `complete()`
 *  above since it's already a short, debounced, one-shot call. */
export async function* streamComplete(req: CompletionRequest): AsyncGenerator<string, void, unknown> {
  if (AI_MAINTENANCE_MODE) throw new AIMaintenanceError();
  switch (req.provider) {
    case "openai":
      yield* streamOpenAI(req);
      return;
    case "anthropic":
      yield* streamAnthropic(req);
      return;
    case "gemini":
      yield* streamGemini(req);
      return;
  }
}

/** Reads an SSE response body and yields each event's raw `data:` payload
 *  (still a string — callers parse it per-provider since the JSON shape
 *  differs). Multi-line `data:` fields within one event are joined with
 *  "\n", matching the SSE spec.
 *
 *  Line endings: the SSE spec allows "\r\n", "\r" or "\n", and Gemini's
 *  `alt=sse` stream uses "\r\n" — splitting on "\n\n" alone never found an
 *  event boundary there, so nothing was yielded until the stream ended and
 *  the call surfaced as "thinking forever" followed by an empty response.
 *  Newlines are normalized before splitting, and whatever is left in the
 *  buffer when the stream closes is flushed as a final event. */
export async function* readSSE(body: ReadableStream<Uint8Array>): AsyncGenerator<string, void, unknown> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const parseEvent = (event: string): string | null => {
    const dataLines = event
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /, ""));
    return dataLines.length > 0 ? dataLines.join("\n") : null;
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      // A chunk may end between "\r" and "\n"; keep a trailing "\r" until
      // the next chunk arrives so it isn't misread as a bare-CR newline.
      const holdCR = buffer.endsWith("\r");
      const ready = (holdCR ? buffer.slice(0, -1) : buffer).replace(/\r\n?/g, "\n");

      const events = ready.split("\n\n");
      buffer = (events.pop() ?? "") + (holdCR ? "\r" : "");

      for (const event of events) {
        const data = parseEvent(event);
        if (data !== null) yield data;
      }
    }
    buffer += decoder.decode();
    const last = parseEvent(buffer.replace(/\r\n?/g, "\n").trim());
    if (last !== null) yield last;
  } finally {
    reader.releaseLock();
  }
}

// ---------------------------------------------------------------------
// OpenAI
// ---------------------------------------------------------------------

async function completeOpenAI({
  apiKey,
  model,
  prompt,
  system,
  history = [],
  maxTokens = 1000,
  signal,
}: Omit<CompletionRequest, "provider">): Promise<string> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    signal,
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      messages: [
        ...(system ? [{ role: "system", content: system }] : []),
        ...history.map((h) => ({ role: h.role, content: h.content })),
        { role: "user", content: prompt },
      ],
    }),
  });

  await assertOk(res, "openai");
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? "";
}

async function* streamOpenAI({
  apiKey,
  model,
  prompt,
  system,
  history = [],
  maxTokens = 1000,
  thinkingLevel,
  signal,
}: Omit<CompletionRequest, "provider">): AsyncGenerator<string, void, unknown> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    signal,
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      stream: true,
      ...(thinkingLevel && thinkingLevel !== "off" ? { reasoning_effort: thinkingLevel } : {}),
      messages: [
        ...(system ? [{ role: "system", content: system }] : []),
        ...history.map((h) => ({ role: h.role, content: h.content })),
        { role: "user", content: prompt },
      ],
    }),
  });

  await assertOk(res, "openai");
  if (!res.body) return;

  for await (const data of readSSE(res.body)) {
    if (data === "[DONE]") return;
    try {
      const parsed = JSON.parse(data);
      const delta = parsed.choices?.[0]?.delta?.content;
      if (delta) yield delta;
    } catch {
      // ignore malformed/partial keep-alive chunks
    }
  }
}

// ---------------------------------------------------------------------
// Anthropic
// ---------------------------------------------------------------------

function anthropicThinking(thinkingLevel: ThinkingLevel | undefined, maxTokens: number) {
  if (!thinkingLevel || thinkingLevel === "off") return { thinking: undefined, maxTokens };
  const budget = THINKING_BUDGETS[thinkingLevel];
  // Extended thinking requires max_tokens to exceed the thinking budget.
  return { thinking: { type: "enabled", budget_tokens: budget }, maxTokens: Math.max(maxTokens, budget + 512) };
}

async function completeAnthropic({
  apiKey,
  model,
  prompt,
  system,
  history = [],
  maxTokens = 1000,
  thinkingLevel,
  signal,
}: Omit<CompletionRequest, "provider">): Promise<string> {
  const { thinking, maxTokens: effectiveMaxTokens } = anthropicThinking(thinkingLevel, maxTokens);
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    signal,
    body: JSON.stringify({
      model,
      max_tokens: effectiveMaxTokens,
      system,
      thinking,
      messages: [...history.map((h) => ({ role: h.role, content: h.content })), { role: "user", content: prompt }],
    }),
  });

  await assertOk(res, "anthropic");
  const data = await res.json();
  return (
    data.content
      ?.filter((b: { type?: string }) => b.type === "text")
      .map((b: { text?: string }) => b.text ?? "")
      .join("") ?? ""
  );
}

async function* streamAnthropic({
  apiKey,
  model,
  prompt,
  system,
  history = [],
  maxTokens = 1000,
  thinkingLevel,
  signal,
}: Omit<CompletionRequest, "provider">): AsyncGenerator<string, void, unknown> {
  const { thinking, maxTokens: effectiveMaxTokens } = anthropicThinking(thinkingLevel, maxTokens);
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    signal,
    body: JSON.stringify({
      model,
      max_tokens: effectiveMaxTokens,
      system,
      thinking,
      stream: true,
      messages: [...history.map((h) => ({ role: h.role, content: h.content })), { role: "user", content: prompt }],
    }),
  });

  await assertOk(res, "anthropic");
  if (!res.body) return;

  for await (const data of readSSE(res.body)) {
    try {
      const parsed = JSON.parse(data);
      // Only surface the answer text itself — thinking-block deltas
      // (type "thinking_delta") are intentionally not streamed to the UI,
      // matching CLAUDE.md's "avoid technical concepts" UX principle.
      if (parsed.type === "content_block_delta" && parsed.delta?.type === "text_delta") {
        yield parsed.delta.text as string;
      }
    } catch {
      // ignore malformed/partial keep-alive chunks
    }
  }
}

// ---------------------------------------------------------------------
// Gemini
// ---------------------------------------------------------------------

/**
 * Gemini's current model generations (2.5+ and 3.x, which is whatever
 * "-latest" currently resolves to) "think" before answering, and unlike
 * Anthropic's extended thinking, that reasoning is billed against the
 * SAME `maxOutputTokens` budget as the visible answer — there is no
 * separate thinking allowance unless you explicitly carve one out. When
 * a request's budget is tight (a short quick-action rewrite, a chat
 * reply capped at 1500 tokens), the model can spend the *entire* budget
 * thinking and leave nothing for the actual answer. Google's API treats
 * that as a "successful" response — 200 OK, `finishReason: "MAX_TOKENS"`,
 * an empty candidate — not an error, which is what was producing a
 * silently blank AI panel reply. In tighter cases (very small budgets)
 * it can instead surface as a genuine 5xx from Google's backend.
 *
 * We deliberately do NOT try to force thinking off by name (e.g.
 * `thinkingBudget: 0`) for the default case: Gemini 2.5 Pro cannot
 * disable thinking at all and may reject 0, while Gemini 3.x uses an
 * entirely different `thinking_level` parameter instead of
 * `thinking_budget` — guessing which scheme the current "-latest" model
 * expects risks a 400 for the wrong generation. Padding the token budget
 * works regardless of which generation is live, which is the whole
 * reason to use the "-latest" aliases in the first place.
 */
const GEMINI_THINKING_HEADROOM = 2048;

interface GeminiCandidate {
  content?: { parts?: { text?: string }[] };
  finishReason?: string;
}
interface GeminiPromptFeedback {
  blockReason?: string;
}

function geminiCandidateText(candidate: GeminiCandidate | undefined): string {
  return candidate?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
}

/** Builds a clear, specific error for a 200 OK response that has no
 *  usable text — see GEMINI_THINKING_HEADROOM above for why this
 *  happens even on a technically-successful call. */
function geminiEmptyResponseError(
  candidate: GeminiCandidate | undefined,
  promptFeedback: GeminiPromptFeedback | undefined
): ProviderResponseError {
  if (promptFeedback?.blockReason) {
    return new ProviderResponseError(`Gemini blocked this request (${promptFeedback.blockReason.toLowerCase()}). Try rephrasing.`);
  }
  switch (candidate?.finishReason) {
    case "MAX_TOKENS":
      return new ProviderResponseError(
        "Gemini ran out of output budget before producing a visible answer — it likely spent it on internal reasoning. Try again, or pick a Flash model in Settings → AI."
      );
    case "SAFETY":
    case "RECITATION":
    case "PROHIBITED_CONTENT":
      return new ProviderResponseError(`Gemini declined to answer (${candidate.finishReason.toLowerCase().replace(/_/g, " ")}).`);
    default:
      return new ProviderResponseError("Gemini returned an empty response. Try again.");
  }
}

async function completeGemini({
  apiKey,
  model,
  prompt,
  system,
  history = [],
  maxTokens = 1000,
  thinkingLevel,
  signal,
}: Omit<CompletionRequest, "provider">): Promise<string> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      signal,
      body: JSON.stringify({
        contents: [
          ...history.map((h) => ({ role: h.role === "assistant" ? "model" : "user", parts: [{ text: h.content }] })),
          { role: "user", parts: [{ text: prompt }] },
        ],
        systemInstruction: system ? { parts: [{ text: system }] } : undefined,
        generationConfig: {
          maxOutputTokens: maxTokens + GEMINI_THINKING_HEADROOM,
          ...(thinkingLevel && thinkingLevel !== "off"
            ? { thinkingConfig: { thinkingBudget: THINKING_BUDGETS[thinkingLevel], includeThoughts: false } }
            : {}),
        },
      }),
    }
  );

  await assertOk(res, "gemini");
  const data = await res.json();
  const candidate: GeminiCandidate | undefined = data.candidates?.[0];
  const text = geminiCandidateText(candidate);
  if (!text) throw geminiEmptyResponseError(candidate, data.promptFeedback);
  return text;
}

async function* streamGemini({
  apiKey,
  model,
  prompt,
  system,
  history = [],
  maxTokens = 1000,
  thinkingLevel,
  signal,
}: Omit<CompletionRequest, "provider">): AsyncGenerator<string, void, unknown> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      signal,
      body: JSON.stringify({
        contents: [
          ...history.map((h) => ({ role: h.role === "assistant" ? "model" : "user", parts: [{ text: h.content }] })),
          { role: "user", parts: [{ text: prompt }] },
        ],
        systemInstruction: system ? { parts: [{ text: system }] } : undefined,
        generationConfig: {
          maxOutputTokens: maxTokens + GEMINI_THINKING_HEADROOM,
          ...(thinkingLevel && thinkingLevel !== "off"
            ? { thinkingConfig: { thinkingBudget: THINKING_BUDGETS[thinkingLevel], includeThoughts: false } }
            : {}),
        },
      }),
    }
  );

  await assertOk(res, "gemini");
  if (!res.body) return;

  let yieldedText = false;
  let lastCandidate: GeminiCandidate | undefined;
  let promptFeedback: GeminiPromptFeedback | undefined;

  for await (const data of readSSE(res.body)) {
    try {
      const parsed = JSON.parse(data);
      if (parsed.promptFeedback) promptFeedback = parsed.promptFeedback;
      const candidate: GeminiCandidate | undefined = parsed.candidates?.[0];
      if (candidate) lastCandidate = candidate;
      const text = geminiCandidateText(candidate);
      if (text) {
        yieldedText = true;
        yield text;
      }
    } catch {
      // ignore malformed/partial keep-alive chunks
    }
  }

  // The stream ended normally (no HTTP error) but never produced a
  // single character of visible text — surface why instead of leaving
  // the caller with a silently blank result.
  if (!yieldedText) throw geminiEmptyResponseError(lastCandidate, promptFeedback);
}
