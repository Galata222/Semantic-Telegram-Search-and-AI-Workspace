import { useState, useEffect, useCallback } from "react";
import type { Summary } from "@telegram-search/core";

type GenerateState = "idle" | "generating" | "preview" | "error";

export function useSummary(): {
  saved: Summary[];
  generateState: GenerateState;
  preview: Summary | null;
  error: string | null;
  generateChat: (chatId: string, hint?: string) => void;
  generateWorkspace: (workspaceId: string, hint?: string) => void;
  save: (summary: Summary) => Promise<void>;
  discard: () => void;
  remove: (id: string) => Promise<void>;
  regenerate: (summary: Summary) => Promise<void>;
  editSummary: (id: string, text: string) => Promise<void>;
} {
  const [saved, setSaved] = useState<Summary[]>([]);
  const [generateState, setGenerateState] = useState<GenerateState>("idle");
  const [preview, setPreview] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSaved = useCallback(() => {
    chrome.runtime
      .sendMessage({ type: "LIST_SUMMARIES" })
      .then((res: unknown) => {
        const r = res as { ok: boolean; result: Summary[] };
        if (r.ok) setSaved(r.result);
      })
      .catch(() => {});
  }, []);

  useEffect(() => { loadSaved(); }, [loadSaved]);

  const runGenerate = useCallback((msgType: string, payload: object) => {
    setGenerateState("generating");
    setPreview(null);
    setError(null);

    chrome.runtime
      .sendMessage({ type: msgType, payload })
      .then((res: unknown) => {
        const r = res as { ok: boolean; result: Summary; error?: string };
        if (r.ok) {
          setPreview(r.result);
          setGenerateState("preview");
        } else {
          setError(r.error ?? "Failed to generate summary");
          setGenerateState("error");
        }
      })
      .catch((err: unknown) => {
        setError(String(err));
        setGenerateState("error");
      });
  }, []);

  const generateChat = useCallback((chatId: string, hint?: string) => {
    runGenerate("SUMMARIZE_CHAT", { chatId, ...(hint && { hint }) });
  }, [runGenerate]);

  const generateWorkspace = useCallback((workspaceId: string, hint?: string) => {
    runGenerate("SUMMARIZE_WORKSPACE", { workspaceId, ...(hint && { hint }) });
  }, [runGenerate]);

  const save = useCallback(async (summary: Summary) => {
    try {
      await chrome.runtime.sendMessage({ type: "SAVE_SUMMARY", payload: { summary } });
    } catch (err) {
      setError(String(err));
      setGenerateState("error");
      return;
    }
    setSaved((prev) => {
      const idx = prev.findIndex((s) => s.id === summary.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = summary;
        return next;
      }
      return [summary, ...prev];
    });
    setPreview(null);
    setGenerateState("idle");
  }, []);

  const discard = useCallback(() => {
    setPreview(null);
    setGenerateState("idle");
    setError(null);
  }, []);

  const remove = useCallback(async (id: string) => {
    try {
      await chrome.runtime.sendMessage({ type: "DELETE_SUMMARY", payload: { id } });
      setSaved((prev) => prev.filter((s) => s.id !== id));
    } catch (err) {
      console.error("Failed to delete summary:", err);
    }
  }, []);

  /** Re-run generation from the same source + hint, replacing the saved summary in place. */
  const regenerate = useCallback(async (summary: Summary) => {
    try {
      const msgType = summary.chatId ? "SUMMARIZE_CHAT" : "SUMMARIZE_WORKSPACE";
      const payload = summary.chatId
        ? { chatId: summary.chatId, ...(summary.hint && { hint: summary.hint }) }
        : { workspaceId: summary.workspaceId, ...(summary.hint && { hint: summary.hint }) };

      const res: { ok: boolean; result: Summary; error?: string } = await chrome.runtime.sendMessage({
        type: msgType,
        payload,
      });
      if (!res.ok) throw new Error(res.error ?? "Failed to regenerate summary");

      const updated: Summary = { ...res.result, id: summary.id };
      await chrome.runtime.sendMessage({ type: "SAVE_SUMMARY", payload: { summary: updated } });
      setSaved((prev) => prev.map((s) => (s.id === summary.id ? updated : s)));
    } catch (err) {
      console.error("Failed to regenerate summary:", err);
    }
  }, []);

  const editSummary = useCallback(async (id: string, text: string) => {
    setSaved((prev) => {
      const existing = prev.find((s) => s.id === id);
      if (!existing) return prev;
      const updated: Summary = { ...existing, text, edited: true };
      void chrome.runtime
        .sendMessage({ type: "SAVE_SUMMARY", payload: { summary: updated } })
        .catch((err: unknown) => console.error("Failed to save edited summary:", err));
      return prev.map((s) => (s.id === id ? updated : s));
    });
  }, []);

  return {
    saved, generateState, preview, error,
    generateChat, generateWorkspace, save, discard, remove,
    regenerate, editSummary,
  };
}
