import { useState } from "react";
import { useWorkspaces } from "../hooks/useWorkspaces.js";
import type { WorkspaceType } from "@telegram-search/core";

const WORKSPACE_TYPES: WorkspaceType[] = [
  "research", "project", "study-group", "task", "reference", "collection",
];

export function WorkspacePanel(): JSX.Element {
  const { workspaces, createWorkspace, deleteWorkspace } = useWorkspaces();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<WorkspaceType>("collection");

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
          <li
            key={ws.id}
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "9px 0",
              borderBottom: "1px solid #f0f0f0",
            }}
          >
            <div>
              <span style={{ fontSize: 13, fontWeight: 500 }}>{ws.name}</span>
              <span style={{ marginLeft: 6, fontSize: 11, color: "#999", background: "#f0f0f0", padding: "1px 5px", borderRadius: 3 }}>
                {ws.type}
              </span>
            </div>
            <button
              onClick={() => void deleteWorkspace(ws.id)}
              style={{ background: "none", border: "none", color: "#ccc", cursor: "pointer", fontSize: 16, padding: "0 4px" }}
              title="Delete workspace"
            >
              ×
            </button>
          </li>
        ))}
      </ul>
    </div>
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
