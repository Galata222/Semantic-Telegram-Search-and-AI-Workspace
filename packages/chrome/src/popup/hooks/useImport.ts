import { useState, useCallback, useEffect } from "react";
import type { ImportProgress } from "@telegram-search/core";

type ImportState = "idle" | "reading" | "importing" | "done" | "error";

export function useImport(): {
  state: ImportState;
  progress: ImportProgress | null;
  error: string | null;
  startImport: (file: File) => void;
  cancelImport: () => void;
  reset: () => void;
} {
  const [state, setState] = useState<ImportState>("idle");
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Listen for progress updates pushed from the SW
  useEffect(() => {
    const listener = (message: { type: string; payload: ImportProgress }) => {
      if (message.type === "IMPORT_PROGRESS") {
        setProgress(message.payload);
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  const startImport = useCallback((file: File) => {
    setState("reading");
    setError(null);
    setProgress(null);

    const reader = new FileReader();
    reader.onload = () => {
      const jsonData = reader.result as string;
      setState("importing");
      chrome.runtime
        .sendMessage({ type: "IMPORT_EXPORT", payload: { jsonData } })
        .then((res: unknown) => {
          const r = res as { ok: boolean; result: ImportProgress; error?: string };
          if (r.ok) {
            setProgress(r.result);
            setState("done");
          } else {
            setError(r.error ?? "Import failed");
            setState("error");
          }
        })
        .catch((err: unknown) => {
          setError(String(err));
          setState("error");
        });
    };
    reader.onerror = () => {
      setError("Could not read file");
      setState("error");
    };
    reader.readAsText(file, "utf-8");
  }, []);

  const cancelImport = useCallback(() => {
    void chrome.runtime.sendMessage({ type: "CANCEL_IMPORT" }).catch(() => {});
  }, []);

  const reset = useCallback(() => {
    setState("idle");
    setProgress(null);
    setError(null);
  }, []);

  return { state, progress, error, startImport, cancelImport, reset };
}
