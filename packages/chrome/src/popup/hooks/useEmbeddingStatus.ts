import { useState, useEffect, useCallback } from "react";

export interface EmbeddingStatus {
  activated: boolean;
  modelReady: boolean;
  modelLoading: boolean;
  loadError: string | null;
  device: "webgpu" | "wasm" | null;
  pendingCount: number;
}

const POLL_INTERVAL = 3_000;

export function useEmbeddingStatus(): EmbeddingStatus {
  const [status, setStatus] = useState<EmbeddingStatus>({
    activated: false,
    modelReady: false,
    modelLoading: false,
    loadError: null,
    device: null,
    pendingCount: 0,
  });

  const fetch = useCallback(() => {
    chrome.runtime
      .sendMessage({ type: "GET_EMBEDDING_STATUS" })
      .then((res: unknown) => {
        const r = res as { ok: boolean; result: EmbeddingStatus };
        if (r.ok) setStatus(r.result);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch();
    const id = setInterval(fetch, POLL_INTERVAL);
    return () => clearInterval(id);
  }, [fetch]);

  return status;
}
