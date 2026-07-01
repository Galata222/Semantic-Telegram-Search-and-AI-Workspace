import { useState, useEffect, useCallback } from "react";
import type { Workspace } from "@telegram-search/core";
import { useStats } from "../hooks/useStats.js";

function fmtBytes(bytes: number): string {
  if (bytes >= 1_073_741_824) return `${(bytes / 1_073_741_824).toFixed(1)} GB`;
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(0)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

// ── Main component ─────────────────────────────────────────────────────────

export function DataManagement(): JSX.Element {
  const { stats } = useStats(20_000);
  const [chatIds, setChatIds] = useState<string[]>([]);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [wsOpen, setWsOpen] = useState(false);

  const usagePct =
    stats?.usageBytes && stats?.quotaBytes && stats.quotaBytes > 0
      ? Math.min(100, Math.round((stats.usageBytes / stats.quotaBytes) * 100))
      : null;

  const refresh = useCallback(() => {
    chrome.runtime
      .sendMessage({ type: "GET_CHAT_IDS" })
      .then((res: unknown) => {
        const r = res as { ok: boolean; result: string[] };
        if (r.ok) setChatIds(r.result);
      })
      .catch(() => {});

    chrome.runtime
      .sendMessage({ type: "LIST_WORKSPACES" })
      .then((res: unknown) => {
        const r = res as { ok: boolean; result: Workspace[] };
        if (r.ok) setWorkspaces(r.result);
      })
      .catch(() => {});
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const deleteChat = async (chatId: string) => {
    try {
      await chrome.runtime.sendMessage({ type: "DELETE_CHAT_INDEX", payload: { chatId } });
      setChatIds((prev) => prev.filter((id) => id !== chatId));
    } catch (err) {
      console.error("Failed to delete chat index:", err);
    }
  };

  const deleteWorkspaceIndex = async (workspaceId: string) => {
    try {
      await chrome.runtime.sendMessage({ type: "DELETE_WORKSPACE_INDEX", payload: { workspaceId } });
    } catch (err) {
      console.error("Failed to unlink workspace messages:", err);
    }
  };

  const deleteWorkspace = async (workspaceId: string) => {
    try {
      await chrome.runtime.sendMessage({ type: "DELETE_WORKSPACE", payload: { id: workspaceId } });
      setWorkspaces((prev) => prev.filter((w) => w.id !== workspaceId));
    } catch (err) {
      console.error("Failed to delete workspace:", err);
    }
  };

  const clearAll = async () => {
    try {
      await chrome.runtime.sendMessage({ type: "CLEAR_ALL_DATA" });
      setChatIds([]);
      // Workspaces live in chrome.storage, not IndexedDB — clearAll only wipes IndexedDB
      refresh();
    } catch (err) {
      console.error("Failed to clear all data:", err);
    }
  };

  const barColor =
    usagePct !== null && usagePct >= 90 ? "#e53935" :
    usagePct !== null && usagePct >= 70 ? "#f57c00" : "#0088cc";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>

      {/* ── Storage quota meter ── */}
      {usagePct !== null && (
        <div style={{ padding: "10px 12px", background: "#f8f9fa", borderRadius: 7, border: "1px solid #eee" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: "#444" }}>Storage usage</span>
            <span style={{ fontSize: 11, color: "#888" }}>
              {stats?.usageBytes ? fmtBytes(stats.usageBytes) : "?"} /{" "}
              {stats?.quotaBytes ? fmtBytes(stats.quotaBytes) : "?"} ({usagePct}%)
            </span>
          </div>
          <div style={{ height: 6, background: "#e0e0e0", borderRadius: 3, overflow: "hidden" }}>
            <div style={{ height: "100%", width: `${usagePct}%`, background: barColor, transition: "width 0.4s ease, background 0.3s", borderRadius: 3 }} />
          </div>
          {usagePct >= 90 && (
            <p style={{ margin: "6px 0 0", fontSize: 11, color: "#c62828" }}>
              ⚠ Storage nearly full. Delete old chats or clear all data to free space.
            </p>
          )}
          {usagePct >= 70 && usagePct < 90 && (
            <p style={{ margin: "6px 0 0", fontSize: 11, color: "#e65100" }}>
              Storage approaching limit. Consider removing unused chat indexes.
            </p>
          )}
        </div>
      )}

      {/* ── Per-chat deletion ── */}
      <Accordion
        title={`Indexed chats${chatIds.length > 0 ? ` (${chatIds.length})` : ""}`}
        open={chatOpen}
        onToggle={() => setChatOpen((o) => !o)}
      >
        {chatIds.length === 0 ? (
          <p style={emptyStyle}>No chats indexed yet.</p>
        ) : (
          <ul style={listStyle}>
            {chatIds.map((id) => (
              <li key={id} style={rowStyle}>
                <span style={{ fontSize: 12, color: "#333", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={id}>
                  {id}
                </span>
                <ConfirmButton
                  label="Delete"
                  confirmLabel="Confirm delete"
                  onConfirm={() => void deleteChat(id)}
                  color="#e53935"
                />
              </li>
            ))}
          </ul>
        )}
      </Accordion>

      {/* ── Per-workspace deletion ── */}
      <Accordion
        title={`Workspaces${workspaces.length > 0 ? ` (${workspaces.length})` : ""}`}
        open={wsOpen}
        onToggle={() => setWsOpen((o) => !o)}
      >
        {workspaces.length === 0 ? (
          <p style={emptyStyle}>No workspaces yet.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {workspaces.map((ws) => (
              <div key={ws.id} style={wsCardStyle}>
                <div style={{ marginBottom: 6 }}>
                  <span style={{ fontSize: 13, fontWeight: 500 }}>{ws.name}</span>
                  <span style={{
                    marginLeft: 6, fontSize: 10, color: "#888",
                    background: "#f0f0f0", padding: "1px 5px", borderRadius: 3,
                  }}>
                    {ws.type}
                  </span>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <ConfirmButton
                    label="Unlink messages"
                    confirmLabel="Confirm unlink"
                    description="Removes all message assignments to this workspace. Messages are kept in the index."
                    onConfirm={() => void deleteWorkspaceIndex(ws.id)}
                    color="#e67e00"
                  />
                  <ConfirmButton
                    label="Delete workspace"
                    confirmLabel="Confirm delete"
                    description="Deletes the workspace. Messages are not deleted."
                    onConfirm={() => void deleteWorkspace(ws.id)}
                    color="#e53935"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </Accordion>

      {/* ── Danger zone ── */}
      <div style={dangerZoneStyle}>
        <div style={{ fontSize: 11, fontWeight: 700, color: "#e53935", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>
          Danger zone
        </div>
        <p style={{ margin: "0 0 10px", fontSize: 12, color: "#777", lineHeight: 1.4 }}>
          Wipes the entire indexed message database. Workspaces are preserved.
          This cannot be undone.
        </p>
        <ConfirmButton
          label="Clear all indexed data"
          confirmLabel="Yes, wipe everything"
          onConfirm={() => void clearAll()}
          color="#e53935"
          wide
        />
      </div>
    </div>
  );
}

// ── Accordion ──────────────────────────────────────────────────────────────────

function Accordion({
  title, open, onToggle, children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <div style={{ border: "1px solid #eee", borderRadius: 7, overflow: "hidden" }}>
      <button
        onClick={onToggle}
        style={{
          width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center",
          padding: "8px 12px", background: open ? "#f8f9fa" : "#fff",
          border: "none", cursor: "pointer", fontSize: 12, fontWeight: 600, color: "#444",
        }}
      >
        <span>{title}</span>
        <span style={{ color: "#aaa", fontSize: 11 }}>{open ? "▲" : "▼"}</span>
      </button>
      {open && (
        <div style={{ padding: "8px 12px 12px", borderTop: "1px solid #eee" }}>
          {children}
        </div>
      )}
    </div>
  );
}

// ── ConfirmButton ──────────────────────────────────────────────────────────────
// Two-click confirmation: first click shows the confirm label, second click fires.

function ConfirmButton({
  label, confirmLabel, description, onConfirm, color, wide = false,
}: {
  label: string;
  confirmLabel: string;
  description?: string;
  onConfirm: () => void;
  color: string;
  wide?: boolean;
}): JSX.Element {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleFirst = (e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirming(true);
  };

  const handleConfirm = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setBusy(true);
    try {
      await Promise.resolve(onConfirm());
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  const cancel = (e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirming(false);
  };

  if (confirming) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {description && <p style={{ margin: 0, fontSize: 11, color: "#777" }}>{description}</p>}
        <div style={{ display: "flex", gap: 5 }}>
          <button
            onClick={(e) => void handleConfirm(e)}
            disabled={busy}
            style={{
              padding: "4px 10px", background: color, color: "#fff",
              border: "none", borderRadius: 5, fontSize: 11,
              cursor: busy ? "wait" : "pointer", fontWeight: 600,
              ...(wide && { width: "100%" }),
            }}
          >
            {busy ? "…" : confirmLabel}
          </button>
          <button
            onClick={cancel}
            style={{
              padding: "4px 10px", background: "#fff", color: "#666",
              border: "1px solid #ddd", borderRadius: 5, fontSize: 11, cursor: "pointer",
            }}
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <button
      onClick={handleFirst}
      style={{
        padding: "4px 10px", background: "#fff", color,
        border: `1px solid ${color}`, borderRadius: 5, fontSize: 11,
        cursor: "pointer",
        ...(wide && { width: "100%", padding: "7px 14px", fontSize: 13 }),
      }}
    >
      {label}
    </button>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────────────

const listStyle: React.CSSProperties = {
  listStyle: "none", margin: 0, padding: 0,
  display: "flex", flexDirection: "column", gap: 4,
};

const rowStyle: React.CSSProperties = {
  display: "flex", alignItems: "center", gap: 8,
  padding: "4px 0", borderBottom: "1px solid #f5f5f5",
};

const wsCardStyle: React.CSSProperties = {
  padding: "8px 10px", background: "#f8f9fa", borderRadius: 6,
};

const emptyStyle: React.CSSProperties = {
  margin: 0, fontSize: 12, color: "#aaa",
};

const dangerZoneStyle: React.CSSProperties = {
  border: "1px solid #ffcdd2", borderRadius: 7,
  padding: "10px 12px", background: "#fff8f8",
};
