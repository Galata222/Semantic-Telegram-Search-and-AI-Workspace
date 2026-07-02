import { useEffect, useRef, useState } from "react";
import type { Workspace } from "@telegram-search/core";

interface Props {
  messageId: string;
  /** Current workspace membership of this message (kept in sync locally). */
  assignedIds: string[];
  workspaces: Workspace[];
  onClose: () => void;
  onAssigned: (workspaceId: string, nowAssigned: boolean) => void;
}

export function WorkspacePicker({ messageId, assignedIds, workspaces, onClose, onAssigned }: Props): JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [suggested, setSuggested] = useState<Map<string, number>>(new Map());

  // Similarity-based suggestions (from message embeddings) — purely advisory,
  // never auto-applied. Silently absent if the message has no embedding yet.
  useEffect(() => {
    let cancelled = false;
    chrome.runtime
      .sendMessage({ type: "SUGGEST_WORKSPACES", payload: { messageId } })
      .then((res: unknown) => {
        if (cancelled) return;
        const r = res as { ok: boolean; result?: { workspace: Workspace; score: number }[] };
        if (r.ok && r.result) {
          setSuggested(new Map(r.result.map((s) => [s.workspace.id, s.score])));
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [messageId]);

  const orderedWorkspaces = [...workspaces].sort((a, b) => {
    const scoreDiff = (suggested.get(b.id) ?? -1) - (suggested.get(a.id) ?? -1);
    return scoreDiff !== 0 ? scoreDiff : 0;
  });

  // Close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [onClose]);

  // Close on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  const toggle = async (workspaceId: string) => {
    if (pending) return;
    const isAssigned = assignedIds.includes(workspaceId);
    setPending(workspaceId);
    try {
      await chrome.runtime.sendMessage({
        type: isAssigned ? "REMOVE_FROM_WORKSPACE" : "ASSIGN_TO_WORKSPACE",
        payload: { workspaceId, messageId },
      });
      onAssigned(workspaceId, !isAssigned);
    } catch {
      // Silently ignore — the checkbox reverts because we didn't update parent state
    } finally {
      setPending(null);
    }
  };

  return (
    <div
      ref={ref}
      style={dropdownStyle}
      onClick={(e) => e.stopPropagation()}
    >
      <div style={headerStyle}>Save to workspace</div>

      {workspaces.length === 0 ? (
        <p style={{ margin: "8px 12px", fontSize: 12, color: "#888" }}>
          No workspaces yet — create one in the Workspaces tab.
        </p>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: "4px 0" }}>
          {orderedWorkspaces.map((ws) => {
            const checked = assignedIds.includes(ws.id);
            const loading = pending === ws.id;
            const isSuggested = suggested.has(ws.id);
            return (
              <li key={ws.id}>
                <label
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "6px 12px",
                    cursor: loading ? "wait" : "pointer",
                    background: isSuggested ? "#fff9ec" : "transparent",
                    transition: "background 0.1s",
                  }}
                  onMouseEnter={(e) => { (e.currentTarget as HTMLLabelElement).style.background = "#f0f8ff"; }}
                  onMouseLeave={(e) => { (e.currentTarget as HTMLLabelElement).style.background = isSuggested ? "#fff9ec" : "transparent"; }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={loading}
                    onChange={() => void toggle(ws.id)}
                    style={{ width: 13, height: 13, cursor: "pointer", flexShrink: 0 }}
                  />
                  <span style={{ fontSize: 12, color: "#222", flex: 1 }}>{ws.name}</span>
                  {isSuggested && (
                    <span style={{ fontSize: 11, color: "#e67e00" }} title="Suggested — similar to messages already in this workspace">
                      ✨
                    </span>
                  )}
                  <span style={{
                    fontSize: 10, color: "#999", background: "#f0f0f0",
                    padding: "1px 5px", borderRadius: 3,
                  }}>
                    {ws.type}
                  </span>
                  {loading && (
                    <span style={{ fontSize: 10, color: "#aaa" }}>…</span>
                  )}
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const dropdownStyle: React.CSSProperties = {
  position: "absolute",
  bottom: "calc(100% + 4px)",
  right: 0,
  width: 220,
  background: "#fff",
  border: "1px solid #ddd",
  borderRadius: 8,
  boxShadow: "0 4px 16px rgba(0,0,0,0.12)",
  zIndex: 100,
  overflow: "hidden",
};

const headerStyle: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 700,
  color: "#888",
  textTransform: "uppercase",
  letterSpacing: 0.5,
  padding: "8px 12px 4px",
  borderBottom: "1px solid #f0f0f0",
};
