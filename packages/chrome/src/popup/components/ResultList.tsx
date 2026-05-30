import { useState, useEffect } from "react";
import type { SearchResult, Workspace } from "@telegram-search/core";
import { WorkspacePicker } from "./WorkspacePicker.js";

interface Props {
  results: SearchResult[];
  isLoading: boolean;
}

const AVATAR_COLORS = [
  "#2AABEE", "#5B86E5", "#8B72E0", "#E74C3C",
  "#E67E22", "#27AE60", "#F39C12", "#1ABC9C",
  "#D35400", "#8E44AD", "#16A085", "#2980B9",
];

function avatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length] ?? "#2AABEE";
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

function Avatar({ name }: { name: string }): JSX.Element {
  const bg = avatarColor(name);
  const letters = initials(name) || "?";
  return (
    <div style={{
      width: 44,
      height: 44,
      borderRadius: "50%",
      background: bg,
      color: "#fff",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      fontSize: 19,
      fontWeight: 600,
      flexShrink: 0,
      letterSpacing: 0.5,
      userSelect: "none",
    }}>
      {letters}
    </div>
  );
}

export function ResultList({ results, isLoading }: Props): JSX.Element {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);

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
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", paddingTop: 40, gap: 10, color: "#9AA1A9" }}>
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#2AABEE" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
        </svg>
        <span style={{ fontSize: 15 }}>Searching…</span>
      </div>
    );
  }

  if (results.length === 0) {
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", paddingTop: 40, gap: 10 }}>
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#C5C9CE" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
        </svg>
        <p style={{ margin: 0, fontSize: 15, color: "#9AA1A9", textAlign: "center", maxWidth: 260 }}>
          No results found. Try a different query or browse more chats to index them.
        </p>
      </div>
    );
  }

  return (
    <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
      {results.map((r) => (
        <ResultCard key={r.message.id} result={r} workspaces={workspaces} />
      ))}
    </ul>
  );
}

function ResultCard({ result: r, workspaces }: { result: SearchResult; workspaces: Workspace[] }): JSX.Element {
  const [hovered, setHovered] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [isOpening, setIsOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const [assignedIds, setAssignedIds] = useState<string[]>(r.message.workspaceIds);

  const openInTelegram = () => {
    if (isOpening) return;
    setIsOpening(true);
    setOpenError(null);

    void chrome.runtime
      .sendMessage({
        type: "OPEN_IN_TELEGRAM",
        payload: { chatId: r.message.chatId, timestamp: r.message.timestamp, chatName: r.message.chatName },
      })
      .then((res: unknown) => {
        const response = res as { ok?: boolean; error?: string };
        if (!response?.ok) throw new Error(response?.error ?? "Telegram could not be opened");
      })
      .catch((err: unknown) => {
        setOpenError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => setIsOpening(false));
  };

  const formattedTime = new Date(r.message.timestamp).toLocaleTimeString(undefined, {
    hour: "2-digit", minute: "2-digit",
  });

  const formattedDate = new Date(r.message.timestamp).toLocaleDateString(undefined, {
    month: "short", day: "numeric",
  });

  const now = new Date();
  const msgDate = new Date(r.message.timestamp);
  const isToday = now.toDateString() === msgDate.toDateString();
  const timeLabel = isToday ? formattedTime : formattedDate;

  const chatName = r.message.chatName || "Unknown";
  const preview = r.snippet ?? r.message.text.slice(0, 160);

  return (
    <li
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: "flex",
        gap: 10,
        padding: "9px 3%",
        background: hovered ? "#F4F8FB" : "#fff",
        cursor: "pointer",
        transition: "background 0.1s",
        borderBottom: "1px solid #F0F2F5",
        position: "relative",
      }}
      onClick={openInTelegram}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openInTelegram(); }
      }}
      aria-label={`Open ${chatName} in Telegram`}
    >
      <Avatar name={chatName} />

      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "center" }}>
        {/* Top row: chat name + time */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 2 }}>
          <span style={{
            fontSize: 15,
            fontWeight: 600,
            color: "#000",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            flex: 1,
            minWidth: 0,
          }}>
            {chatName}
          </span>
          <span style={{ fontSize: 13, color: "#9AA1A9", flexShrink: 0, marginLeft: 8 }}>
            {timeLabel}
          </span>
        </div>

        {/* Sender name */}
        {r.message.senderName && (
          <span style={{
            fontSize: 13.5,
            color: "#2AABEE",
            fontWeight: 500,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            marginBottom: 1,
          }}>
            {r.message.senderName}
          </span>
        )}

        {/* Message preview */}
        <p style={{
          margin: 0,
          fontSize: 14,
          color: "#707579",
          lineHeight: 1.4,
          display: "-webkit-box",
          WebkitLineClamp: 2,
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
        }}>
          {preview}
        </p>

        {/* Bottom row: badges + workspace button */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 5 }}>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            <ModeBadge mode={r.mode} />
            {r.message.type !== "text" && <TypeBadge type={r.message.type} />}
            {r.message.attachments.length > 0 && (
              <span style={tgBadge("#F1F3F5", "#707579")}>
                {r.message.attachments.length} file{r.message.attachments.length > 1 ? "s" : ""}
              </span>
            )}
            {r.message.links.length > 0 && (
              <span style={tgBadge("#F1F3F5", "#707579")}>
                {r.message.links.length} link{r.message.links.length > 1 ? "s" : ""}
              </span>
            )}
            {assignedIds.length > 0 && (
              <span style={tgBadge("#E8F4FB", "#2AABEE")}>
                {assignedIds.length} space{assignedIds.length > 1 ? "s" : ""}
              </span>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
            <div style={{ position: "relative" }}>
              <button
                onClick={(e) => { e.stopPropagation(); setPickerOpen((o) => !o); }}
                title="Save to workspace"
                style={{
                  background: pickerOpen ? "#E8F4FB" : "none",
                  border: `1px solid ${pickerOpen ? "#2AABEE" : "#E0E3E7"}`,
                  borderRadius: 6,
                  padding: "2px 7px",
                  fontSize: 12,
                  color: pickerOpen ? "#2AABEE" : "#9AA1A9",
                  cursor: "pointer",
                  transition: "all 0.15s",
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

            {hovered && (
              <span style={{ fontSize: 12, color: "#2AABEE", fontWeight: 500 }}>
                {isOpening ? "Opening…" : "Open →"}
              </span>
            )}
          </div>
        </div>
      </div>

      {openError && (
        <div style={{
          position: "absolute", bottom: 6, left: 68, right: 14,
          fontSize: 11, color: "#c62828",
        }}>
          {openError}
        </div>
      )}
    </li>
  );
}

function ModeBadge({ mode }: { mode: string }): JSX.Element {
  const config: Record<string, { bg: string; fg: string; label: string }> = {
    lexical:           { bg: "#EEF6EC", fg: "#4A7C59",  label: "keyword"  },
    "semantic-rerank": { bg: "#EEF2FF", fg: "#4A4FB5",  label: "semantic" },
    "full-semantic":   { bg: "#F3E8FF", fg: "#7C3AED",  label: "AI"       },
    archived:          { bg: "#FEF3EC", fg: "#9A5C2A",  label: "archive"  },
  };
  const { bg, fg, label } = config[mode] ?? { bg: "#F1F3F5", fg: "#707579", label: mode };
  return <span style={tgBadge(bg, fg)}>{label}</span>;
}

function TypeBadge({ type }: { type: string }): JSX.Element {
  const icons: Record<string, string> = {
    photo: "🖼", document: "📄", link: "🔗", voice: "🎙", video: "🎬", sticker: "🎭",
  };
  return <span style={tgBadge("#F1F3F5", "#707579")}>{icons[type] ?? type}</span>;
}

function tgBadge(bg: string, fg: string): React.CSSProperties {
  return {
    fontSize: 11,
    fontWeight: 600,
    padding: "2px 7px",
    borderRadius: 5,
    background: bg,
    color: fg,
  };
}
