import { useState, useCallback } from "react";

type ExportState = "idle" | "exporting" | "done" | "error";

export interface ExportResult {
  messageCount: number;
  workspaceCount: number;
  chatCount: number;
  fileSizeKb: number;
  filename: string;
}

export function useExport(): {
  state: ExportState;
  result: ExportResult | null;
  error: string | null;
  startExport: () => void;
  reset: () => void;
} {
  const [state, setState] = useState<ExportState>("idle");
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const startExport = useCallback(() => {
    setState("exporting");
    setError(null);
    setResult(null);

    chrome.runtime
      .sendMessage({ type: "EXPORT_INDEX" })
      .then((res: unknown) => {
        const r = res as {
          ok: boolean;
          result: {
            json: string;
          };
          error?: string;
        };

        if (!r.ok) {
          setError(r.error ?? "Export failed");
          setState("error");
          return;
        }

        const { json } = r.result;

        // Parse stats from the serialised payload to show in the UI
        const parsed = JSON.parse(json) as {
          stats: { messageCount: number; workspaceCount: number; chatCount: number };
        };

        const filename = `telegram-search-${new Date().toISOString().slice(0, 10)}.json`;
        const blob = new Blob([json], { type: "application/json" });
        const url = URL.createObjectURL(blob);

        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = filename;
        anchor.click();

        // Revoke after a tick to let the browser queue the download
        setTimeout(() => URL.revokeObjectURL(url), 1000);

        setResult({
          ...parsed.stats,
          fileSizeKb: Math.round(blob.size / 1024),
          filename,
        });
        setState("done");
      })
      .catch((err: unknown) => {
        setError(String(err));
        setState("error");
      });
  }, []);

  const reset = useCallback(() => {
    setState("idle");
    setResult(null);
    setError(null);
  }, []);

  return { state, result, error, startExport, reset };
}
