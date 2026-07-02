import { useState, useEffect } from "react";
import { useWorkspaces } from "../hooks/useWorkspaces.js";
import type { Workspace, WorkspaceType, Message } from "@telegram-search/core";

const WORKSPACE_TYPES: WorkspaceType[] = [
  "research", "project", "study-group", "task", "reference", "collection",
];

export function WorkspacePanel(): JSX.Element {
  const {
    workspaces, createWorkspace, updateWorkspace, deleteWorkspace,
    mergeWorkspaces, pinItem, unpinItem, getWorkspaceMessages,
  } = useWorkspaces();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<WorkspaceType>("collection");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const handleCreate = async () => {
    if (!name.trim()) return;
    await createWorkspace({ name: name.trim(), type });
    setName("");
    setCreating(false);
  };

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        <h2 style={{ fontSize: 14, margin: 0 }}>Workspaces</h2>
        <button onClick={() => setCreating((v) => !v)} style={smallBtn}>
          {creating ? "Cancel" : "+ New"}
        </button>
      </div>

      {creating && (
        <div style={{ background: "#f5f5f5", borderRadius: 8, padding: 12, marginBottom: 12 }}>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Workspace name"
            autoFocus
            onKeyDown={(e) => { if (e.key === "Enter") void handleCreate(); }}
            style={{ width: "100%", padding: "6px 10px", borderRadius: 5, border: "1px solid #ddd", fontSize: 13, boxSizing: "border-box" }}
          />
          <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center" }}>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as WorkspaceType)}
              style={{ flex: 1, padding: "5px 8px", borderRadius: 5, border: "1px solid #ddd", fontSize: 12 }}
            >
              {WORKSPACE_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <button onClick={() => void handleCreate()} style={{ ...smallBtn, background: "#0088cc", color: "#fff" }}>
              Create
            </button>
          </div>
        </div>
      )}

      {workspaces.length === 0 && !creating && (
        <p style={{ color: "#999", fontSize: 13 }}>
          No workspaces yet. Create one to group related messages.
        </p>
      )}

      <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
        {workspaces.map((ws) => (
          <WorkspaceRow
            key={ws.id}
            workspace={ws}
            allWorkspaces={workspaces}
            expanded={expandedId === ws.id}
            onToggleExpand={() => setExpandedId((cur) => (cur === ws.id ? null : ws.id))}
            onUpdate={(patch) => updateWorkspace(ws.id, patch)}
            onDelete={() => void deleteWorkspace(ws.id)}
            onMerge={(targetId) => void mergeWorkspaces(ws.id, targetId)}
            onPin={(messageId) => void pinItem(ws.id, messageId)}
            onUnpin={(messageId) => void unpinItem(ws.id, messageId)}
            loadMessages={() => getWorkspaceMessages(ws.id)}
          />
        ))}
      </ul>
    </div>
  );
}

// ── Row ───────────────────────────────────────────────────────────────────────

function WorkspaceRow({
  workspace: ws,
  allWorkspaces,
  expanded,
  onToggleExpand,
  onUpdate,
  onDelete,
  onMerge,
  onPin,
  onUnpin,
  loadMessages,
}: {
  workspace: Workspace;
  allWorkspaces: Workspace[];
  expanded: boolean;
  onToggleExpand: () => void;
  onUpdate: (patch: { name?: string; type?: WorkspaceType }) => void;
  onDelete: () => void;
  onMerge: (targetId: string) => void;
  onPin: (messageId: string) => void;
  onUnpin: (messageId: string) => void;
  loadMessages: () => Promise<Message[]>;
}): JSX.Element {
  const [renaming, setRenaming] = useState(false);
  const [merging, setMerging] = useState(false);
  const [draftName, setDraftName] = useState(ws.name);
  const [draftType, setDraftType] = useState<WorkspaceType>(ws.type);
  const [mergeTarget, setMergeTarget] = useState("");

  const otherWorkspaces = allWorkspaces.filter((w) => w.id !== ws.id);

  const startRename = () => {
    setDraftName(ws.name);
    setDraftType(ws.type);
    setRenaming(true);
    setMerging(false);
  };

  const saveRename = () => {
    if (!draftName.trim()) return;
    onUpdate({ name: draftName.trim(), type: draftType });
    setRenaming(false);
  };

  const startMerge = () => {
    setMergeTarget(otherWorkspaces[0]?.id ?? "");
    setMerging(true);
    setRenaming(false);
  };

  const confirmMerge = () => {
    if (!mergeTarget) return;
    onMerge(mergeTarget);
    setMerging(false);
  };

  return (
    <li style={{ borderBottom: "1px solid #f0f0f0" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "9px 0" }}>
        {renaming ? (
          <div style={{ display: "flex", gap: 6, flex: 1, alignItems: "center" }}>
            <input
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              autoFocus
              onKeyDown={(e) => { if (e.key === "Enter") saveRename(); if (e.key === "Escape") setRenaming(false); }}
              style={{ flex: 1, padding: "4px 8px", borderRadius: 5, border: "1px solid #ddd", fontSize: 13 }}
            />
            <select
              value={draftType}
              onChange={(e) => setDraftType(e.target.value as WorkspaceType)}
              style={{ padding: "4px 6px", borderRadius: 5, border: "1px solid #ddd", fontSize: 12 }}
            >
              {WORKSPACE_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <button onClick={saveRename} style={{ ...iconBtn, color: "#0088cc" }} title="Save">✓</button>
            <button onClick={() => setRenaming(false)} style={iconBtn} title="Cancel">×</button>
          </div>
        ) : (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0, cursor: "pointer" }} onClick={onToggleExpand}>
              <span style={{ fontSize: 11, color: "#bbb", width: 12 }}>{expanded ? "▼" : "▶"}</span>
              <span style={{ fontSize: 13, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{ws.name}</span>
              <span style={{ marginLeft: 6, fontSize: 11, color: "#999", background: "#f0f0f0", padding: "1px 5px", borderRadius: 3, flexShrink: 0 }}>
                {ws.type}
              </span>
              {ws.pinnedMessageIds.length > 0 && (
                <span style={{ marginLeft: 4, fontSize: 11, color: "#e67e00", flexShrink: 0 }} title="Pinned items">
                  📌 {ws.pinnedMessageIds.length}
                </span>
              )}
            </div>
            <div style={{ display: "flex", gap: 2, flexShrink: 0 }}>
              <button onClick={startRename} style={iconBtn} title="Rename">✎</button>
              {otherWorkspaces.length > 0 && (
                <button onClick={startMerge} style={iconBtn} title="Merge into another workspace">⇄</button>
              )}
              <button onClick={onDelete} style={{ ...iconBtn, color: "#ccc", fontSize: 16 }} title="Delete workspace">×</button>
            </div>
          </>
        )}
      </div>

      {merging && (
        <div style={{ display: "flex", gap: 6, alignItems: "center", padding: "0 0 9px", flexWrap: "wrap" }}>
          <span style={{ fontSize: 12, color: "#777" }}>Merge into:</span>
          <select
            value={mergeTarget}
            onChange={(e) => setMergeTarget(e.target.value)}
            style={{ flex: 1, minWidth: 100, padding: "4px 6px", borderRadius: 5, border: "1px solid #ddd", fontSize: 12 }}
          >
            {otherWorkspaces.map((w) => (
              <option key={w.id} value={w.id}>{w.name}</option>
            ))}
          </select>
          <button onClick={confirmMerge} style={{ ...smallBtn, background: "#0088cc", color: "#fff" }}>Merge</button>
          <button onClick={() => setMerging(false)} style={smallBtn}>Cancel</button>
        </div>
      )}

      {expanded && (
        <WorkspaceDetail
          workspace={ws}
          onPin={onPin}
          onUnpin={onUnpin}
          loadMessages={loadMessages}
        />
      )}
    </li>
  );
}

// ── Detail (pinned + all items) ─────────────────────────────────────────────

function WorkspaceDetail({
  workspace: ws,
  onPin,
  onUnpin,
  loadMessages,
}: {
  workspace: Workspace;
  onPin: (messageId: string) => void;
  onUnpin: (messageId: string) => void;
  loadMessages: () => Promise<Message[]>;
}): JSX.Element {
  const [messages, setMessages] = useState<Message[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadMessages().then((result) => {
      if (!cancelled) setMessages(result);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws.id]);

  if (messages === null) {
    return <p style={{ ...mutedStyle, padding: "4px 0 12px" }}>Loading…</p>;
  }

  if (messages.length === 0) {
    return <p style={{ ...mutedStyle, padding: "4px 0 12px" }}>No messages assigned to this workspace yet.</p>;
  }

  const pinned = messages.filter((m) => ws.pinnedMessageIds.includes(m.id));
  const rest = messages.filter((m) => !ws.pinnedMessageIds.includes(m.id));

  return (
    <div style={{ padding: "2px 0 12px", display: "flex", flexDirection: "column", gap: 10 }}>
      {pinned.length > 0 && (
        <div>
          <div style={detailLabelStyle}>Pinned ({pinned.length})</div>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
            {pinned.map((m) => (
              <MessageRow key={m.id} message={m} pinned onTogglePin={() => onUnpin(m.id)} />
            ))}
          </ul>
        </div>
      )}
      <div>
        <div style={detailLabelStyle}>All items ({rest.length})</div>
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
          {rest.map((m) => (
            <MessageRow key={m.id} message={m} pinned={false} onTogglePin={() => onPin(m.id)} />
          ))}
        </ul>
      </div>
    </div>
  );
}

function MessageRow({
  message: m,
  pinned,
  onTogglePin,
}: {
  message: Message;
  pinned: boolean;
  onTogglePin: () => void;
}): JSX.Element {
  return (
    <li style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 8px", background: "#f8f9fa", borderRadius: 6 }}>
      <button
        onClick={onTogglePin}
        style={{ ...iconBtn, color: pinned ? "#e67e00" : "#ccc", flexShrink: 0 }}
        title={pinned ? "Unpin" : "Pin to workspace"}
      >
        📌
      </button>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontSize: 11, color: "#999" }}>{m.chatName || m.chatId}</div>
        <div style={{ fontSize: 12, color: "#333", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {m.text || "(no text)"}
        </div>
      </div>
    </li>
  );
}

const smallBtn: React.CSSProperties = {
  padding: "4px 10px",
  border: "1px solid #ddd",
  borderRadius: 5,
  background: "#fff",
  fontSize: 12,
  cursor: "pointer",
};

const iconBtn: React.CSSProperties = {
  background: "none",
  border: "none",
  cursor: "pointer",
  fontSize: 13,
  padding: "0 4px",
  lineHeight: 1,
};

const mutedStyle: React.CSSProperties = { margin: 0, fontSize: 12, color: "#aaa" };

const detailLabelStyle: React.CSSProperties = {
  fontSize: 10, fontWeight: 700, color: "#888", textTransform: "uppercase",
  letterSpacing: 0.5, marginBottom: 5,
};
