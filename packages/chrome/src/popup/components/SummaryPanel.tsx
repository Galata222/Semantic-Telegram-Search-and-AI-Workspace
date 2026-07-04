import { useState, useEffect } from "react";
import type { Workspace, Summary } from "@telegram-search/core";
import { useSummary } from "../hooks/useSummary.js";
import { useSettings } from "../hooks/useSettings.js";
import { SignInGate } from "./SignInGate.js";

export function SummaryPanel(): JSX.Element {
  const {
    saved, generateState, preview, error,
    generateChat, generateWorkspace, save, discard, remove,
    regenerate, editSummary,
  } = useSummary();
  const { settings, setSettings } = useSettings();

  const [chats, setChats] = useState<{ id: string; name: string }[]>([]);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [sourceType, setSourceType] = useState<"chat" | "workspace">("chat");
  const [selectedChat, setSelectedChat] = useState("");
  const [selectedWorkspace, setSelectedWorkspace] = useState("");
  const [hint, setHint] = useState("");

  useEffect(() => {
    chrome.runtime
      .sendMessage({ type: "GET_CHATS" })
      .then((res: unknown) => {
        const r = res as { ok: boolean; result: { id: string; name: string }[] };
        if (r.ok && r.result.length > 0) {
          setChats(r.result);
          setSelectedChat(r.result[0]?.id ?? "");
        }
      })
      .catch(() => {});

    chrome.runtime
      .sendMessage({ type: "LIST_WORKSPACES" })
      .then((res: unknown) => {
        const r = res as { ok: boolean; result: Workspace[] };
        if (r.ok && r.result.length > 0) {
          setWorkspaces(r.result);
          setSelectedWorkspace(r.result[0]?.id ?? "");
        }
      })
      .catch(() => {});
  }, []);

  const handleGenerate = () => {
    if (sourceType === "chat") {
      if (!selectedChat) return;
      generateChat(selectedChat, hint || undefined);
    } else {
      if (!selectedWorkspace) return;
      generateWorkspace(selectedWorkspace, hint || undefined);
    }
  };

  const nothingIndexed = chats.length === 0 && workspaces.length === 0;

  if (!settings) {
    return <p style={mutedStyle}>Loading…</p>;
  }

  if (!settings.googleAccount) {
    return <SignInGate feature="AI summaries" onSettingsChange={setSettings} />;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>

      {/* ── Generate form ── */}
      <div>
        <SectionLabel>Generate summary</SectionLabel>

        {nothingIndexed ? (
          <p style={mutedStyle}>
            Browse Telegram Web to index messages first, then come back here to summarize them.
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {/* Source toggle */}
            <div style={{ display: "flex", gap: 0, border: "1px solid #ddd", borderRadius: 6, overflow: "hidden", width: "fit-content" }}>
              {(["chat", "workspace"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setSourceType(t)}
                  style={{
                    padding: "5px 14px", border: "none", fontSize: 12,
                    background: sourceType === t ? "#0088cc" : "#fff",
                    color: sourceType === t ? "#fff" : "#555",
                    cursor: "pointer", fontWeight: sourceType === t ? 600 : 400,
                  }}
                >
                  {t === "chat" ? "Chat" : "Workspace"}
                </button>
              ))}
            </div>

            {/* Source selector */}
            {sourceType === "chat" ? (
              chats.length === 0 ? (
                <p style={mutedStyle}>No indexed chats found.</p>
              ) : (
                <select
                  value={selectedChat}
                  onChange={(e) => setSelectedChat(e.target.value)}
                  style={selectStyle}
                >
                  {chats.map((chat) => (
                    <option key={chat.id} value={chat.id}>{chat.name}</option>
                  ))}
                </select>
              )
            ) : (
              workspaces.length === 0 ? (
                <p style={mutedStyle}>No workspaces yet — create one in the Workspaces tab.</p>
              ) : (
                <select
                  value={selectedWorkspace}
                  onChange={(e) => setSelectedWorkspace(e.target.value)}
                  style={selectStyle}
                >
                  {workspaces.map((ws) => (
                    <option key={ws.id} value={ws.id}>{ws.name}</option>
                  ))}
                </select>
              )
            )}

            {/* Optional hint */}
            <input
              type="text"
              value={hint}
              onChange={(e) => setHint(e.target.value)}
              placeholder="Optional focus (e.g. action items, decisions…)"
              style={{ ...selectStyle, color: "#333" }}
            />

            <button
              onClick={handleGenerate}
              disabled={generateState === "generating"}
              style={{
                ...primaryBtn,
                opacity: generateState === "generating" ? 0.7 : 1,
                cursor: generateState === "generating" ? "wait" : "pointer",
              }}
            >
              {generateState === "generating" ? "Generating…" : "Summarize"}
            </button>

            {generateState === "error" && (
              <p style={{ margin: 0, fontSize: 12, color: "#c62828" }}>✗ {error}</p>
            )}
          </div>
        )}
      </div>

      {/* ── Preview ── */}
      {preview && generateState === "preview" && (
        <>
          <hr style={dividerStyle} />
          <div>
            <SectionLabel>Preview</SectionLabel>
            <SummaryCard summary={preview} onDelete={null} onRegenerate={null} onEdit={null} />
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button onClick={() => void save(preview)} style={primaryBtn}>
                Save summary
              </button>
              <button onClick={discard} style={secondaryBtn}>
                Discard
              </button>
            </div>
          </div>
        </>
      )}

      {/* ── Saved summaries ── */}
      {saved.length > 0 && (
        <>
          <hr style={dividerStyle} />
          <div>
            <SectionLabel>Saved ({saved.length})</SectionLabel>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {saved.map((s) => (
                <SummaryCard
                  key={s.id}
                  summary={s}
                  onDelete={() => void remove(s.id)}
                  onRegenerate={() => void regenerate(s)}
                  onEdit={(text) => void editSummary(s.id, text)}
                />
              ))}
            </div>
          </div>
        </>
      )}

      {saved.length === 0 && !preview && !nothingIndexed && generateState !== "generating" && (
        <p style={mutedStyle}>No saved summaries yet. Generate one above and click "Save".</p>
      )}
    </div>
  );
}

// ── SummaryCard ───────────────────────────────────────────────────────────────

function SummaryCard({
  summary,
  onDelete,
  onRegenerate,
  onEdit,
}: {
  summary: Summary;
  onDelete: (() => void) | null;
  onRegenerate: (() => void) | null;
  onEdit: ((text: string) => void) | null;
}): JSX.Element {
  const [expanded, setExpanded] = useState(true);
  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState(summary.text);
  const [regenerating, setRegenerating] = useState(false);

  const date = new Date(summary.generatedAt).toLocaleDateString(undefined, {
    year: "numeric", month: "short", day: "numeric",
  });
  const time = new Date(summary.generatedAt).toLocaleTimeString(undefined, {
    hour: "2-digit", minute: "2-digit",
  });

  const scopeLabel = summary.chatId
    ? `Chat: ${summary.chatId}`
    : summary.workspaceId
    ? `Workspace`
    : "General";

  const startEdit = () => {
    setDraftText(summary.text);
    setEditing(true);
  };

  const saveEdit = () => {
    if (draftText.trim() && onEdit) onEdit(draftText.trim());
    setEditing(false);
  };

  const handleRegenerate = async () => {
    if (!onRegenerate || regenerating) return;
    setRegenerating(true);
    try {
      await Promise.resolve(onRegenerate());
    } finally {
      setRegenerating(false);
    }
  };

  return (
    <div style={cardStyle}>
      {/* Card header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 6 }}>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <SourceBadge source={summary.source} />
          <span style={{ fontSize: 11, color: "#888" }}>{scopeLabel}</span>
          <span style={{ fontSize: 11, color: "#bbb" }}>{date} {time}</span>
          {summary.edited && (
            <span style={{ fontSize: 10, color: "#999", fontStyle: "italic" }}>edited</span>
          )}
        </div>
        <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
          <button
            onClick={() => setExpanded((v) => !v)}
            style={iconBtn}
            title={expanded ? "Collapse" : "Expand"}
          >
            {expanded ? "▲" : "▼"}
          </button>
          {onEdit && !editing && (
            <button onClick={startEdit} style={iconBtn} title="Edit summary">
              ✎
            </button>
          )}
          {onRegenerate && (
            <button
              onClick={() => void handleRegenerate()}
              disabled={regenerating}
              style={{ ...iconBtn, cursor: regenerating ? "wait" : "pointer" }}
              title="Regenerate summary"
            >
              {regenerating ? "…" : "↻"}
            </button>
          )}
          {onDelete && (
            <button onClick={onDelete} style={{ ...iconBtn, color: "#e53935" }} title="Delete summary">
              ×
            </button>
          )}
        </div>
      </div>

      {/* Summary text */}
      {expanded && (
        <>
          {editing ? (
            <div style={{ marginBottom: 8 }}>
              <textarea
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                autoFocus
                rows={4}
                style={{
                  width: "100%", boxSizing: "border-box", padding: 8, fontSize: 13,
                  fontFamily: "inherit", lineHeight: 1.5, borderRadius: 6, border: "1px solid #ddd",
                  resize: "vertical",
                }}
              />
              <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                <button onClick={saveEdit} style={{ ...smallInlineBtn, background: "#0088cc", color: "#fff", borderColor: "#0088cc" }}>
                  Save
                </button>
                <button onClick={() => setEditing(false)} style={smallInlineBtn}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <p style={{ margin: "0 0 8px", fontSize: 13, color: "#333", lineHeight: 1.5 }}>
              {summary.text}
            </p>
          )}

          {/* Action items */}
          {summary.actionItems.length > 0 && (
            <div>
              <div style={{ fontSize: 10, fontWeight: 700, color: "#888", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 5 }}>
                Action items
              </div>
              <ul style={{ margin: 0, paddingLeft: 16, display: "flex", flexDirection: "column", gap: 3 }}>
                {summary.actionItems.map((item, i) => (
                  <li key={i} style={{ fontSize: 12, color: "#444", lineHeight: 1.4 }}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ── Source badge ──────────────────────────────────────────────────────────────

function SourceBadge({ source }: { source: "local" | "cloud" }): JSX.Element {
  const isLocal = source === "local";
  return (
    <span style={{
      fontSize: 10, fontWeight: 700, padding: "2px 6px", borderRadius: 4,
      background: isLocal ? "#eef6ec" : "#eef2ff",
      color: isLocal ? "#4a7c59" : "#4a4fb5",
    }}>
      {isLocal ? "⚙ local" : "☁ cloud"}
    </span>
  );
}

// ── Small pieces ──────────────────────────────────────────────────────────────

function SectionLabel({ children }: { children: React.ReactNode }): JSX.Element {
  return (
    <div style={{ fontSize: 11, fontWeight: 700, color: "#888", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 8 }}>
      {children}
    </div>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const mutedStyle: React.CSSProperties = { margin: 0, fontSize: 12, color: "#aaa", lineHeight: 1.5 };
const dividerStyle: React.CSSProperties = { margin: 0, border: "none", borderTop: "1px solid #eee" };
const selectStyle: React.CSSProperties = {
  width: "100%", padding: "5px 8px", borderRadius: 5,
  border: "1px solid #ddd", fontSize: 12, boxSizing: "border-box",
};
const primaryBtn: React.CSSProperties = {
  padding: "7px 16px", background: "#0088cc", color: "#fff",
  border: "none", borderRadius: 6, fontSize: 13, cursor: "pointer",
};
const secondaryBtn: React.CSSProperties = {
  padding: "7px 14px", background: "#fff", color: "#444",
  border: "1.5px solid #ddd", borderRadius: 6, fontSize: 13, cursor: "pointer",
};
const cardStyle: React.CSSProperties = {
  border: "1px solid #e8e8e8", borderRadius: 8,
  padding: "10px 12px", background: "#fafafa",
};
const iconBtn: React.CSSProperties = {
  background: "none", border: "none", cursor: "pointer",
  fontSize: 14, color: "#aaa", padding: "0 3px", lineHeight: 1,
};
const smallInlineBtn: React.CSSProperties = {
  padding: "4px 10px", background: "#fff", color: "#444",
  border: "1px solid #ddd", borderRadius: 5, fontSize: 12, cursor: "pointer",
};
