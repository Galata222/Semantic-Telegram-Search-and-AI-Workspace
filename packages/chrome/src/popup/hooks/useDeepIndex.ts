import { useCallback, useEffect, useState } from "react";
import type { DeepIndexProgress } from "../../content-scripts/deep-index.js";

const IDLE: DeepIndexProgress = {
  status: "idle",
  chatId: null,
  chatName: null,
  rounds: 0,
  batchesSent: 0,
  messagesSeen: 0,
};

export function useDeepIndex(): {
  progress: DeepIndexProgress;
  start: () => Promise<void>;
  stop: () => Promise<void>;
  error: string | null;
} {
  const [progress, setProgress] = useState<DeepIndexProgress>(IDLE);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const raw: unknown = await chrome.runtime.sendMessage({ type: "GET_DEEP_INDEX_STATUS" });
      const res = raw as { ok: boolean; result: DeepIndexProgress };
      if (res.ok) setProgress(res.result);
    } catch {
      // ignore poll failures
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = setInterval(() => {
      void refresh();
    }, 800);
    return () => clearInterval(id);
  }, [refresh]);

  const start = useCallback(async () => {
    setError(null);
    try {
      const raw: unknown = await chrome.runtime.sendMessage({ type: "START_DEEP_INDEX" });
      const res = raw as {
        ok: boolean;
        result?: DeepIndexProgress;
        error?: string;
      };
      if (!res.ok) {
        setError((res.error ?? "Could not start indexing").replace(/^Error:\s*/, ""));
        await refresh();
        return;
      }
      if (res.result) setProgress(res.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [refresh]);

  const stop = useCallback(async () => {
    try {
      const raw: unknown = await chrome.runtime.sendMessage({ type: "STOP_DEEP_INDEX" });
      const res = raw as { ok: boolean; result: DeepIndexProgress };
      if (res.ok) setProgress(res.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  return { progress, start, stop, error };
}
