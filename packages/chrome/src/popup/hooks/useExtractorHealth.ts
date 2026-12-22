import { useEffect, useState } from "react";
import type { ExtractorHealth } from "../../content-scripts/health.js";

export function useExtractorHealth(pollMs = 12_000): ExtractorHealth | null {
  const [health, setHealth] = useState<ExtractorHealth | null>(null);

  useEffect(() => {
    let cancelled = false;

    const tick = async () => {
      try {
        const raw: unknown = await chrome.runtime.sendMessage({ type: "GET_EXTRACTOR_HEALTH" });
        const res = raw as { ok: boolean; result: ExtractorHealth };
        if (!cancelled && res.ok) setHealth(res.result);
      } catch {
        // ignore
      }
    };

    void tick();
    const id = setInterval(() => void tick(), pollMs);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [pollMs]);

  return health;
}
