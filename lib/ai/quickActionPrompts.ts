import type { AIQuickAction } from "@/lib/types/ai";

export interface QuickActionRequest {
  system: string;
  prompt: string;
  maxTokens: number;
}

export interface QuickActionOptions {
  /** Required for "translate"; ignored otherwise. */
  targetLanguage?: string;
  /** Required for "custom"; ignored otherwise. */
  customInstruction?: string;
}

/** Rough chars-per-token, just enough to size maxTokens sensibly relative
 *  to the input instead of hard-coding one number for every note length. */
function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Each action gets its own carefully scoped system prompt rather than one
 * generic "do X to this text" template — the goal is output that reads
 * like it came from a competent human editor doing exactly that task, not
 * a chatbot narrating what it's about to do. Every prompt ends with an
 * explicit "return only the result" instruction so streamed output can be
 * inserted straight into the document with no stripping.
 */
export function buildQuickActionRequest(
  action: AIQuickAction,
  input: string,
  opts: QuickActionOptions = {}
): QuickActionRequest {
  const inputTokens = estimateTokens(input);

  switch (action) {
    case "summarize":
      return {
        system:
          "You are a precise, economical editor. Read the text and produce the shortest summary " +
          "that still fully captures the main idea and the specific details a reader would actually " +
          "need (key facts, decisions, numbers, names) — not a vague restatement. Cut filler, cut " +
          "throat-clearing like 'This text discusses...', and never add information that isn't in " +
          "the source. Match the register and vocabulary level of the original (casual notes get a " +
          "casual summary; technical writing keeps its terminology) rather than defaulting to a " +
          "formal tone. Use bullet points only if the source itself is a list or the content is " +
          "clearly enumerable; otherwise write plain sentences. Return only the summary — no title, " +
          "no preamble, no meta-commentary.",
        prompt: input,
        maxTokens: Math.max(150, Math.min(600, Math.round(inputTokens * 0.4))),
      };

    case "rewrite":
      return {
        system:
          "Rewrite the following text so it reads more clearly and naturally, while preserving its " +
          "exact meaning, every fact, and its overall intent. Keep the author's own voice — their " +
          "level of formality, their vocabulary, their sentence rhythm — and only change what's " +
          "actually awkward, redundant, unclear, or grammatically off. Do not pad it out or make it " +
          "more formal than the original unless that's clearly the goal. Preserve any markdown " +
          "formatting (lists, headings, emphasis) exactly as structured in the input. Return only " +
          "the rewritten text, with no preamble or explanation of what you changed.",
        prompt: input,
        maxTokens: Math.max(200, Math.round(inputTokens * 1.4)),
      };

    case "explain":
      return {
        system:
          "Explain the following text in plain, accessible language, as if to an intelligent reader " +
          "who is encountering this specific topic for the first time. Unpack any jargon, dense " +
          "reasoning, or implicit assumptions. Don't just paraphrase or restate the text in slightly " +
          "different words — actually clarify what it means and, where relevant, why it matters or " +
          "how the pieces connect. Keep it as short as it can be while still being genuinely " +
          "clarifying. Return only the explanation, no preamble.",
        prompt: input,
        maxTokens: Math.max(200, Math.min(700, Math.round(inputTokens * 0.8 + 150))),
      };

    case "fix-grammar":
      return {
        system:
          "Correct only the grammar, spelling, and punctuation errors in the following text. Do not " +
          "rephrase, restructure sentences, swap word choices for 'better' ones, or change the " +
          "tone/register — every change you make must be fixing an actual error, not a style " +
          "preference. If there are no errors, return the text unchanged. Preserve original " +
          "formatting and line breaks exactly. Return only the corrected text, no preamble, no list " +
          "of what was fixed.",
        prompt: input,
        maxTokens: Math.max(150, Math.round(inputTokens * 1.2)),
      };

    case "continue-writing": {
      return {
        system:
          "Continue the following text naturally from exactly where it stops. Match its existing " +
          "tone, vocabulary, sentence structure, and train of thought closely enough that a reader " +
          "couldn't tell where the original ends and the continuation begins. If it ends mid-list or " +
          "mid-structure, continue that structure. Do not summarize, repeat, or re-introduce what's " +
          "already been written — pick up the thread and move it forward by roughly a paragraph (or " +
          "a few list items). Return only the continuation, starting exactly where the text leaves " +
          "off, with no preamble.",
        prompt: input,
        maxTokens: 350,
      };
    }

    case "translate": {
      const language = opts.targetLanguage?.trim() || "the requested language";
      return {
        system:
          `Translate the following text into ${language}. Preserve the original meaning, tone, and ` +
          "register exactly — a casual note should read as a casual note in translation, not a " +
          "formal one. Preserve formatting: line breaks, lists, and headings should stay in the same " +
          "structure. Do not add commentary, notes about translation choices, or the original text " +
          "alongside the translation. Return only the translated text.",
        prompt: input,
        maxTokens: Math.max(200, Math.round(inputTokens * 1.6)),
      };
    }

    case "custom": {
      const instruction = opts.customInstruction?.trim() || "Improve this text.";
      return {
        system:
          "Follow the user's instruction exactly, applying it to the text provided below. Return " +
          "only the direct result of applying that instruction to the text — no preamble, no " +
          "restating the instruction, no meta-commentary — unless the instruction is itself a " +
          "question that calls for a short conversational answer rather than a document edit.",
        prompt: `Instruction: ${instruction}\n\nText:\n${input}`,
        maxTokens: Math.max(300, Math.round(inputTokens * 1.5 + 200)),
      };
    }
  }
}
