import { create } from "zustand";
import type { AIMessage, AIContextConfig } from "@/lib/types/ai";
import { DEFAULT_AI_CONTEXT } from "@/lib/types/ai";

/**
 * Deliberately NOT persisted (no zustand `persist` middleware, unlike
 * e.g. useSettingsStore) — a conversation is a working session, not
 * workspace content. Anyone who wants to keep one exports it to markdown
 * (see toMarkdown/fromMarkdown below), same as any other note.
 */
interface AIConversationState {
  messages: AIMessage[];
  context: AIContextConfig;

  addMessage: (message: AIMessage) => void;
  updateMessage: (id: string, content: string, streaming?: boolean) => void;
  clear: () => void;
  setContext: (patch: Partial<AIContextConfig>) => void;
  addUploadedFile: (file: { id: string; name: string; content: string; truncated: boolean }) => void;
  removeUploadedFile: (id: string) => void;
}

export const useAIConversationStore = create<AIConversationState>((set) => ({
  messages: [],
  context: DEFAULT_AI_CONTEXT,

  addMessage: (message) => set((state) => ({ messages: [...state.messages, message] })),

  updateMessage: (id, content, streaming) =>
    set((state) => ({
      messages: state.messages.map((m) => (m.id === id ? { ...m, content, streaming } : m)),
    })),

  clear: () => set({ messages: [] }),

  setContext: (patch) => set((state) => ({ context: { ...state.context, ...patch } })),

  addUploadedFile: (file) =>
    set((state) => ({ context: { ...state.context, uploadedFiles: [...state.context.uploadedFiles, file] } })),

  removeUploadedFile: (id) =>
    set((state) => ({
      context: { ...state.context, uploadedFiles: state.context.uploadedFiles.filter((f) => f.id !== id) },
    })),
}));

export function conversationToMarkdown(messages: AIMessage[]): string {
  return messages
    .map((m) => `### ${m.role === "user" ? "You" : "Assistant"}\n\n${m.content.trim()}`)
    .join("\n\n---\n\n");
}

export function conversationFromMarkdown(text: string): AIMessage[] {
  const blocks = text.split(/\n---\n/);
  const messages: AIMessage[] = [];
  for (const block of blocks) {
    const match = block.match(/###\s*(You|Assistant)\s*\n+([\s\S]*)/i);
    if (!match) continue;
    const role: AIMessage["role"] = match[1].toLowerCase() === "you" ? "user" : "assistant";
    const content = match[2].trim();
    if (!content) continue;
    messages.push({ id: crypto.randomUUID(), role, content, createdAt: new Date().toISOString() });
  }
  return messages;
}
