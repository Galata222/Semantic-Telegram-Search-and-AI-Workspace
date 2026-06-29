import { useState, useEffect, useCallback } from "react";
import type { Workspace, CreateWorkspaceInput } from "@telegram-search/core";

export function useWorkspaces(): {
  workspaces: Workspace[];
  createWorkspace: (input: CreateWorkspaceInput) => Promise<void>;
  deleteWorkspace: (id: string) => Promise<void>;
  refresh: () => void;
} {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);

  const refresh = useCallback(() => {
    chrome.runtime
      .sendMessage({ type: "LIST_WORKSPACES" })
      .then((res: unknown) => {
        const r = res as { ok: boolean; result: Workspace[] };
        if (r.ok) setWorkspaces(r.result);
      })
      .catch(() => {});
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const createWorkspace = useCallback(async (input: CreateWorkspaceInput) => {
    const res: { ok: boolean; result: Workspace } = await chrome.runtime.sendMessage({
      type: "CREATE_WORKSPACE",
      payload: input,
    });
    if (res.ok) setWorkspaces((prev) => [...prev, res.result]);
  }, []);

  const deleteWorkspace = useCallback(async (id: string) => {
    await chrome.runtime.sendMessage({ type: "DELETE_WORKSPACE", payload: { id } });
    setWorkspaces((prev) => prev.filter((w) => w.id !== id));
  }, []);

  return { workspaces, createWorkspace, deleteWorkspace, refresh };
}
