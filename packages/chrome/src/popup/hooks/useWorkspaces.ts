import { useState, useEffect, useCallback } from "react";
import type { Workspace, CreateWorkspaceInput, Message } from "@telegram-search/core";

export function useWorkspaces(): {
  workspaces: Workspace[];
  createWorkspace: (input: CreateWorkspaceInput) => Promise<void>;
  updateWorkspace: (id: string, patch: Partial<CreateWorkspaceInput>) => Promise<void>;
  deleteWorkspace: (id: string) => Promise<void>;
  mergeWorkspaces: (sourceId: string, targetId: string) => Promise<void>;
  pinItem: (workspaceId: string, messageId: string) => Promise<void>;
  unpinItem: (workspaceId: string, messageId: string) => Promise<void>;
  getWorkspaceMessages: (workspaceId: string) => Promise<Message[]>;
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
    try {
      const res: { ok: boolean; result: Workspace } = await chrome.runtime.sendMessage({
        type: "CREATE_WORKSPACE",
        payload: input,
      });
      if (res.ok) setWorkspaces((prev) => [...prev, res.result]);
    } catch (err) {
      console.error("Failed to create workspace:", err);
    }
  }, []);

  const updateWorkspace = useCallback(async (id: string, patch: Partial<CreateWorkspaceInput>) => {
    try {
      const res: { ok: boolean; result: Workspace } = await chrome.runtime.sendMessage({
        type: "UPDATE_WORKSPACE",
        payload: { id, ...patch },
      });
      if (res.ok) setWorkspaces((prev) => prev.map((w) => (w.id === id ? res.result : w)));
    } catch (err) {
      console.error("Failed to update workspace:", err);
    }
  }, []);

  const deleteWorkspace = useCallback(async (id: string) => {
    try {
      await chrome.runtime.sendMessage({ type: "DELETE_WORKSPACE", payload: { id } });
      setWorkspaces((prev) => prev.filter((w) => w.id !== id));
    } catch (err) {
      console.error("Failed to delete workspace:", err);
    }
  }, []);

  const mergeWorkspaces = useCallback(async (sourceId: string, targetId: string) => {
    try {
      const res: { ok: boolean; result: Workspace } = await chrome.runtime.sendMessage({
        type: "MERGE_WORKSPACES",
        payload: { sourceId, targetId },
      });
      if (res.ok) {
        setWorkspaces((prev) =>
          prev.filter((w) => w.id !== sourceId).map((w) => (w.id === targetId ? res.result : w))
        );
      }
    } catch (err) {
      console.error("Failed to merge workspaces:", err);
    }
  }, []);

  const pinItem = useCallback(async (workspaceId: string, messageId: string) => {
    try {
      const res: { ok: boolean } = await chrome.runtime.sendMessage({
        type: "PIN_ITEM",
        payload: { workspaceId, messageId },
      });
      if (res.ok) {
        setWorkspaces((prev) =>
          prev.map((w) =>
            w.id === workspaceId && !w.pinnedMessageIds.includes(messageId)
              ? { ...w, pinnedMessageIds: [...w.pinnedMessageIds, messageId] }
              : w
          )
        );
      }
    } catch (err) {
      console.error("Failed to pin item:", err);
    }
  }, []);

  const unpinItem = useCallback(async (workspaceId: string, messageId: string) => {
    try {
      const res: { ok: boolean } = await chrome.runtime.sendMessage({
        type: "UNPIN_ITEM",
        payload: { workspaceId, messageId },
      });
      if (res.ok) {
        setWorkspaces((prev) =>
          prev.map((w) =>
            w.id === workspaceId
              ? { ...w, pinnedMessageIds: w.pinnedMessageIds.filter((id) => id !== messageId) }
              : w
          )
        );
      }
    } catch (err) {
      console.error("Failed to unpin item:", err);
    }
  }, []);

  const getWorkspaceMessages = useCallback(async (workspaceId: string): Promise<Message[]> => {
    try {
      const res: { ok: boolean; result: Message[] } = await chrome.runtime.sendMessage({
        type: "GET_WORKSPACE_MESSAGES",
        payload: { workspaceId },
      });
      return res.ok ? res.result : [];
    } catch (err) {
      console.error("Failed to load workspace messages:", err);
      return [];
    }
  }, []);

  return {
    workspaces,
    createWorkspace,
    updateWorkspace,
    deleteWorkspace,
    mergeWorkspaces,
    pinItem,
    unpinItem,
    getWorkspaceMessages,
    refresh,
  };
}
