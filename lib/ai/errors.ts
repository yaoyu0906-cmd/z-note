import type { Provider } from "@/lib/ai/providers";
import { AI_MAINTENANCE_MESSAGE } from "@/lib/ai/maintenance";

const PROVIDER_LABEL: Record<Provider, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  gemini: "Gemini",
};

/**
 * Every provider call in this app eventually throws either a
 * `ProviderHttpError` (see providers.ts — has a real HTTP status) or a
 * generic fetch/AbortError. This turns either into one short, actionable
 * sentence instead of a raw JSON error body, so the selection toolbar and
 * AI panel never show something like `OpenAI error 401: {"error":{...}}`.
 */
export function friendlyAIError(err: unknown, provider?: Provider): string {
  const label = provider ? PROVIDER_LABEL[provider] : "the AI provider";

  if (err instanceof AIMaintenanceError) return AI_MAINTENANCE_MESSAGE;

  if (err instanceof DOMException && err.name === "AbortError") {
    return "Cancelled.";
  }

  if (err instanceof ProviderHttpError) {
    switch (err.status) {
      case 401:
      case 403:
        return "Error: Invalid API key. Check your key in Settings → AI.";
      case 404:
        return `Error: Model not found for ${label}. Try a different model in Settings → AI.`;
      case 429:
        return `Error: Rate limited by ${label}. Wait a moment and try again.`;
      case 400:
        return `Error: ${label} rejected the request. The input may be too long for this model.`;
      default:
        if (err.status >= 500) return `Error: ${label} is temporarily unavailable. Try again shortly.`;
        return `Error: ${label} request failed (${err.status}).`;
    }
  }

  if (err instanceof TypeError && /fetch|network/i.test(err.message)) {
    return "Error: Couldn't reach the AI provider. Check your connection.";
  }

  if (err instanceof Error && /no api key|vault is locked/i.test(err.message)) {
    return "Error: Add and unlock an API key in Settings → AI first.";
  }

  // Thrown by providers.ts when a provider returns a normal 200 OK but
  // the response itself is unusable (empty candidate, safety block, a
  // shape the parser doesn't recognize) — the message is already written
  // to be shown as-is, so pass it through instead of genericizing it away.
  if (err instanceof ProviderResponseError) {
    return `Error: ${err.message}`;
  }

  return `Error: Something went wrong talking to ${label}. Try again.`;
}

/** Thrown by providers.ts for any non-OK HTTP response, carrying the real
 *  status code so friendlyAIError can map it without re-parsing text. */
export class ProviderHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ProviderHttpError";
    this.status = status;
  }
}

/** Thrown by providers.ts when a request technically succeeds (2xx) but
 *  produced nothing usable — an empty candidate, a safety/recitation
 *  block, a token budget exhausted before any visible output, or a
 *  response shape the parser doesn't recognize. Distinct from
 *  ProviderHttpError (a real non-2xx failure) because the fix a person
 *  needs is different: retry/adjust settings, not "check your API key". */
export class ProviderResponseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderResponseError";
  }
}

/** Thrown instead of making any request while AI_MAINTENANCE_MODE is on
 *  (see lib/ai/maintenance.ts). */
export class AIMaintenanceError extends Error {
  constructor() {
    super("AI is under maintenance");
    this.name = "AIMaintenanceError";
  }
}
