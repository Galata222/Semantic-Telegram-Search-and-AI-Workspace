import { useState, useEffect, useCallback } from "react";
import type { IndexStats } from "@telegram-search/core";

export function useStats(pollIntervalMs = 10_000): {
  stats: IndexStats | null;
  refresh: () => void;
} {
  const [stats, setStats] = useState<IndexStats | null>(null);

  const refresh = useCallback(() => {
    chrome.runtime
      .sendMessage({ type: "GET_STATS" })
      .then((res: unknown) => {
        const r = res as { ok: boolean; result: IndexStats };
        if (r.ok) setStats(r.result);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    refresh();
    const interval = setInterval(refresh, pollIntervalMs);
    return () => clearInterval(interval);
  }, [refresh, pollIntervalMs]);

  return { stats, refresh };
}
