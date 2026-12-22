import { useCallback, useState } from "react";
import type { RagAnswer } from "@telegram-search/core";

type RagState = "idle" | "asking" | "done" | "error";

export function useRag(): {
  state: RagState;
  answer: RagAnswer | null;
  error: string | null;
  ask: (question: string) => void;
  reset: () => void;
} {
  const [state, setState] = useState<RagState>("idle");
  const [answer, setAnswer] = useState<RagAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ask = useCallback((question: string) => {
    const q = question.trim();
    if (!q) return;
    setState("asking");
    setError(null);
    setAnswer(null);
    chrome.runtime
      .sendMessage({ type: "ASK_RAG", payload: { question: q, limit: 8 } })
      .then((res: unknown) => {
        const r = res as { ok: boolean; result: RagAnswer; error?: string };
        if (r.ok) {
          setAnswer(r.result);
          setState("done");
        } else {
          setError(r.error ?? "Could not answer");
          setState("error");
        }
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : String(err));
        setState("error");
      });
  }, []);

  const reset = useCallback(() => {
    setState("idle");
    setAnswer(null);
    setError(null);
  }, []);

  return { state, answer, error, ask, reset };
}
