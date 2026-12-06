import { useCallback, useRef, useState } from "react";
import { streamComplete, type Provider } from "@/lib/ai/providers";
import { buildQuickActionRequest, type QuickActionOptions } from "@/lib/ai/quickActionPrompts";
import { friendlyAIError } from "@/lib/ai/errors";
import { AI_MAINTENANCE_MODE, AI_MAINTENANCE_MESSAGE } from "@/lib/ai/maintenance";
import { QUICK_ACTION_IS_EDIT, type AIQuickAction, type ThinkingLevel } from "@/lib/types/ai";

export interface QuickActionRunnerState {
  status: "idle" | "running" | "done" | "error";
  action: AIQuickAction | null;
  result: string;
  error: string | null;
  isEdit: boolean;
}

const IDLE_STATE: QuickActionRunnerState = {
  status: "idle",
  action: null,
  result: "",
  error: null,
  isEdit: false,
};

interface RunnerConfig {
  provider: Provider;
  apiKey: string | null;
  model: string;
  thinkingLevel?: ThinkingLevel;
}

export function useQuickActionRunner({ provider, apiKey, model, thinkingLevel }: RunnerConfig) {
  const [state, setState] = useState<QuickActionRunnerState>(IDLE_STATE);
  const abortRef = useRef<AbortController | null>(null);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setState(IDLE_STATE);
  }, []);

  const run = useCallback(
    async (action: AIQuickAction, input: string, opts: QuickActionOptions = {}) => {
      if (AI_MAINTENANCE_MODE) {
        setState({ status: "error", action, result: "", error: AI_MAINTENANCE_MESSAGE, isEdit: false });
        return;
      }
      if (!apiKey) {
        setState({ status: "error", action, result: "", error: friendlyAIError(new Error("no api key")), isEdit: false });
        return;
      }
      if (!input.trim()) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const { system, prompt, maxTokens } = buildQuickActionRequest(action, input, opts);
      setState({ status: "running", action, result: "", error: null, isEdit: QUICK_ACTION_IS_EDIT[action] });

      try {
        let acc = "";
        for await (const chunk of streamComplete({
          provider,
          apiKey,
          model,
          system,
          prompt,
          maxTokens,
          thinkingLevel,
          signal: controller.signal,
        })) {
          acc += chunk;
          setState((prev) => (prev.status === "running" ? { ...prev, result: acc } : prev));
        }
        setState((prev) => (prev.action === action ? { ...prev, status: "done", result: acc } : prev));
      } catch (err) {
        setState({
          status: "error",
          action,
          result: "",
          error: friendlyAIError(err, provider),
          isEdit: QUICK_ACTION_IS_EDIT[action],
        });
      }
    },
    [apiKey, provider, model, thinkingLevel]
  );

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    setState(IDLE_STATE);
  }, []);

  return { state, run, cancel, reset };
}
