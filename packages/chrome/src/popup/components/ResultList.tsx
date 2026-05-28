import { useState, useEffect } from "react";
import type { SearchResult, Workspace } from "@telegram-search/core";
import { WorkspacePicker } from "./WorkspacePicker.js";

interface Props {
  results: SearchResult[];
  isLoading: boolean;
}

export function ResultList({ results, isLoading }: Props): JSX.Element {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);

  // Load workspaces once — needed for the assignment picker on each card
  useEffect(() => {
    chrome.runtime
      .sendMessage({ type: "LIST_WORKSPACES" })
      .then((res: unknown) => {
        const r = res as { ok: boolean; result: Workspace[] };
        if (r.ok) setWorkspaces(r.result);
      })
      .catch(() => {});
  }, []);

  if (isLoading) {
    return <p style={{ color: "#999", marginTop: 16 }}>Searching…</p>;
  }

  if (results.length === 0) {
    return (
      <p style={{ color: "#999", marginTop: 16 }}>
        No results found. Try a different query or browse more chats to index them.
      </p>
    );
  }

  return (
    <ul style={{ listStyle: "none", padding: 0, marginTop: 12, display: "flex", flexDirection: "column", gap: 6 }}>
      {results.map((r) => (
        <ResultCard key={r.message.id} result={r} workspaces={workspaces} />
      ))}
    </ul>
  );
}

function ResultCard({ result: r, workspaces }: { result: SearchResult; workspaces: Workspace[] }): JSX.Element {
  const [hovered, setHovered] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  // Track assignment locally so toggles are instant without a refetch
  const [assignedIds, setAssignedIds] = useState<string[]>(r.message.workspaceIds);

  const openInTelegram = () => {
    void chrome.runtime.sendMessage({
      type: "OPEN_IN_TELEGRAM",
      payload: { chatId: r.message.chatId, timestamp: r.message.timestamp },
    });
  };

  const formattedDate = new Date(r.message.timestamp).toLocaleDateString(undefined, {
    year: "numeric", month: "short", day: "numeric",
  });

  const formattedTime = new Date(r.message.timestamp).toLocaleTimeString(undefined, {
    hour: "2-digit", minute: "2-digit",
  });

  return (
    <li
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        border: `1px solid ${hovered ? "#b3d9f0" : "#eee"}`,
        borderRadius: 8,
        padding: "10px 12px",
        background: hovered ? "#f5fbff" : "#fff",
        cursor: "pointer",
        transition: "border-color 0.15s, background 0.15s",
      }}
      onClick={openInTelegram}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") openInTelegram(); }}
      aria-label={`Open ${r.message.chatName} in Telegram`}
    >
      {/* Header row: chat name + date + mode badge */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 6, marginBottom: 5 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
          <span style={{
            fontSize: 12, fontWeight: 600, color: "#0088cc",
            whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
          }}>
            {r.message.chatName}
          </span>
          {r.message.senderName && (
            <span style={{ fontSize: 11, color: "#888" }}>
              {r.message.senderName}
            </span>
          )}
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2, flexShrink: 0 }}>
          <span style={{ fontSize: 11, color: "#aaa", whiteSpace: "nowrap" }}>
            {formattedDate}
          </span>
          <span style={{ fontSize: 10, color: "#ccc", whiteSpace: "nowrap" }}>
            {formattedTime}
          </span>
        </div>
      </div>

      {/* Snippet */}
      <p style={{
        margin: 0, fontSize: 13, color: "#333", lineHeight: 1.45,
        display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical",
        overflow: "hidden",
      }}>
        {r.snippet ?? r.message.text.slice(0, 200)}
      </p>

      {/* Footer row: mode + attachments + actions */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 7 }}>
        <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
          <ModeBadge mode={r.mode} />
          {r.message.type !== "text" && (
            <TypeBadge type={r.message.type} />
          )}
          {r.message.attachments.length > 0 && (
            <span style={badgeStyle("#f3f3f3", "#777")}>
              {r.message.attachments.length} file{r.message.attachments.length > 1 ? "s" : ""}
            </span>
          )}
          {r.message.links.length > 0 && (
            <span style={badgeStyle("#f3f3f3", "#777")}>
              {r.message.links.length} link{r.message.links.length > 1 ? "s" : ""}
            </span>
          )}
          {assignedIds.length > 0 && (
            <span style={badgeStyle("#e8f4fb", "#0088cc")}>
              {assignedIds.length} workspace{assignedIds.length > 1 ? "s" : ""}
            </span>
          )}
        </div>

        <div style={{ display: "flex", gap: 8, alignItems: "center", flexShrink: 0 }}>
          {/* Workspace assignment button */}
          <div style={{ position: "relative" }}>
            <button
              onClick={(e) => { e.stopPropagation(); setPickerOpen((o) => !o); }}
              title="Save to workspace"
              style={{
                background: "none",
                border: `1px solid ${pickerOpen ? "#0088cc" : "#ddd"}`,
                borderRadius: 5,
                padding: "2px 7px",
                fontSize: 12,
                color: pickerOpen ? "#0088cc" : "#888",
                cursor: "pointer",
                transition: "border-color 0.15s, color 0.15s",
              }}
            >
              🏷
            </button>
            {pickerOpen && (
              <WorkspacePicker
                messageId={r.message.id}
                assignedIds={assignedIds}
                workspaces={workspaces}
                onClose={() => setPickerOpen(false)}
                onAssigned={(wsId, nowAssigned) => {
                  setAssignedIds((prev) =>
                    nowAssigned ? [...prev, wsId] : prev.filter((id) => id !== wsId)
                  );
                }}
              />
            )}
          </div>

          <span style={{
            fontSize: 11, color: hovered ? "#0088cc" : "#bbb",
            fontWeight: 500, transition: "color 0.15s",
          }}>
            Open in Telegram →
          </span>
        </div>
      </div>
    </li>
  );
}

// ── Badges ────────────────────────────────────────────────────────────────────

function ModeBadge({ mode }: { mode: string }): JSX.Element {
  const config: Record<string, { bg: string; fg: string; label: string }> = {
    lexical:           { bg: "#eef6ec", fg: "#4a7c59",  label: "keyword"  },
    "semantic-rerank": { bg: "#eef2ff", fg: "#4a4fb5",  label: "semantic" },
    "full-semantic":   { bg: "#f3e8ff", fg: "#7c3aed",  label: "AI"       },
    archived:          { bg: "#fef3ec", fg: "#9a5c2a",  label: "archive"  },
  };
  const { bg, fg, label } = config[mode] ?? { bg: "#f0f0f0", fg: "#888", label: mode };
  return <span style={badgeStyle(bg, fg)}>{label}</span>;
}

function TypeBadge({ type }: { type: string }): JSX.Element {
  const icons: Record<string, string> = {
    photo: "🖼", document: "📄", link: "🔗", voice: "🎙", video: "🎬", sticker: "🎭",
  };
  return (
    <span style={badgeStyle("#f3f3f3", "#777")}>
      {icons[type] ?? type}
    </span>
  );
}

function badgeStyle(bg: string, fg: string): React.CSSProperties {
  return {
    fontSize: 10, fontWeight: 600, padding: "2px 6px",
    borderRadius: 4, background: bg, color: fg,
  };
}
