import { useState, useEffect } from "react";
import type { Message, SearchResult, Workspace } from "@telegram-search/core";
import { highlightTerms, tokenize } from "@telegram-search/core";
import { WorkspacePicker } from "./WorkspacePicker.js";

interface Props {
  results: SearchResult[];
  isLoading: boolean;
  query?: string;
}

/** Prefer word and bigram tokens so CJK/Thai unigrams do not highlight every character. */
function highlightTokens(query: string): string[] {
  const tokens = tokenize(query);
  const longer = tokens.filter((token) => token.length > 1);
  return longer.length > 0 ? longer : tokens;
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

export function ResultList({ results, isLoading, query = "" }: Props): JSX.Element {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const highlightQueryTerms = highlightTokens(query);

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
      <div role="status" aria-live="polite" style={{ display: "flex", flexDirection: "column", alignItems: "center", paddingTop: 40, gap: 10, color: "#9AA1A9" }}>
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#2AABEE" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
        </svg>
        <span style={{ fontSize: 15 }}>Searching…</span>
      </div>
    );
  }

  if (results.length === 0) {
    return (
      <div role="status" style={{ display: "flex", flexDirection: "column", alignItems: "center", paddingTop: 40, gap: 10 }}>
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#C5C9CE" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
        </svg>
        <p style={{ margin: 0, fontSize: 15, color: "#9AA1A9", textAlign: "center", maxWidth: 260 }}>
          No results found. Try a different query or browse more chats to index them.
        </p>
      </div>
    );
  }

  return (
    <ul style={{ listStyle: "none", padding: 0, margin: 0 }} aria-label="Search results">
      {results.map((r) => (
        <ResultCard key={r.message.id} result={r} workspaces={workspaces} highlightTerms={highlightQueryTerms} />
      ))}
    </ul>
  );
}

function ResultCard({
  result: r,
  workspaces,
  highlightTerms: terms,
}: {
  result: SearchResult;
  workspaces: Workspace[];
  highlightTerms: string[];
}): JSX.Element {
  const [hovered, setHovered] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [assignedIds, setAssignedIds] = useState<string[]>(r.message.workspaceIds);
  const [topSuggestion, setTopSuggestion] = useState<{ workspace: Workspace; score: number } | null>(null);
  const [suggestBusy, setSuggestBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    chrome.runtime
      .sendMessage({ type: "SUGGEST_WORKSPACES", payload: { messageId: r.message.id } })
      .then((res: unknown) => {
        if (cancelled) return;
        const response = res as { ok: boolean; result?: { workspace: Workspace; score: number }[] };
        const first = response.ok ? response.result?.[0] : undefined;
        setTopSuggestion(first && !assignedIds.includes(first.workspace.id) ? first : null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [r.message.id, assignedIds.join("|")]);

  const acceptSuggestion = async () => {
    if (!topSuggestion || suggestBusy) return;
    setSuggestBusy(true);
    try {
      await chrome.runtime.sendMessage({
        type: "ASSIGN_TO_WORKSPACE",
        payload: { workspaceId: topSuggestion.workspace.id, messageId: r.message.id },
      });
      setAssignedIds((prev) =>
        prev.includes(topSuggestion.workspace.id) ? prev : [...prev, topSuggestion.workspace.id],
      );
      setTopSuggestion(null);
    } catch {
      // leave chip visible
    } finally {
      setSuggestBusy(false);
    }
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
  const assignedWorkspaces = workspaces.filter((ws) => assignedIds.includes(ws.id));

  return (
    <>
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
        onClick={() => setDetailsOpen(true)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setDetailsOpen(true); }
        }}
        aria-label={`Open result from ${chatName}`}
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
            <HighlightedText text={preview} terms={terms} />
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
              {topSuggestion && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void acceptSuggestion();
                  }}
                  disabled={suggestBusy}
                  title={`Suggested workspace (${Math.round(topSuggestion.score * 100)}% similar)`}
                  aria-label={`Add to workspace ${topSuggestion.workspace.name}`}
                  style={{
                    border: "1px solid #F0C36A",
                    background: "#FFF8E7",
                    color: "#9A6B00",
                    borderRadius: 6,
                    padding: "2px 7px",
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: suggestBusy ? "wait" : "pointer",
                    maxWidth: 120,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {suggestBusy ? "…" : `+ ${topSuggestion.workspace.name}`}
                </button>
              )}
              <div style={{ position: "relative" }}>
                <button
                  onClick={(e) => { e.stopPropagation(); setPickerOpen((o) => !o); }}
                  title="Save to workspace"
                  aria-label="Save to workspace"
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
                  Open →
                </span>
              )}
            </div>
          </div>
        </div>

      </li>

      {detailsOpen && (
        <ResultDetailsModal
          result={r}
          assignedWorkspaces={assignedWorkspaces}
          onClose={() => setDetailsOpen(false)}
        />
      )}
    </>
  );
}

function ResultDetailsModal({
  result: r,
  assignedWorkspaces,
  onClose,
}: {
  result: SearchResult;
  assignedWorkspaces: Workspace[];
  onClose: () => void;
}): JSX.Element {
  const [jumpState, setJumpState] = useState<"idle" | "jumping" | "done" | "error">("idle");
  const [jumpMessage, setJumpMessage] = useState<string | null>(null);
  const [context, setContext] = useState<Message[]>([]);
  const [contextLoading, setContextLoading] = useState(true);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    setContextLoading(true);
    chrome.runtime
      .sendMessage({
        type: "GET_MESSAGE_CONTEXT",
        payload: { messageId: r.message.id, before: 5, after: 5 },
      })
      .then((res: unknown) => {
        if (cancelled) return;
        const response = res as { ok: boolean; result: { messages: Message[] } };
        if (response.ok) setContext(response.result.messages);
      })
      .catch(() => {
        if (!cancelled) setContext([r.message]);
      })
      .finally(() => {
        if (!cancelled) setContextLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [r.message]);

  const jumpToTelegram = async (): Promise<void> => {
    setJumpState("jumping");
    setJumpMessage(null);
    try {
      const raw: unknown = await chrome.runtime.sendMessage({
        type: "JUMP_TO_MESSAGE",
        payload: {
          chatId: r.message.chatId,
          ...(r.message.nativeId !== undefined && { nativeId: r.message.nativeId }),
          chatName: r.message.chatName,
        },
      });
      const res = raw as { ok: boolean; result?: { ok: boolean; reason?: string }; error?: string };

      if (!res.ok) {
        setJumpState("error");
        setJumpMessage(res.error ?? "Jump failed");
        return;
      }
      const result = res.result;
      if (result && result.ok === false) {
        setJumpState("error");
        setJumpMessage(result.reason ?? "Jump failed");
        return;
      }
      setJumpState("done");
      setJumpMessage(result?.reason ?? "Opened in Telegram");
    } catch (err) {
      setJumpState("error");
      setJumpMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const chatName = r.message.chatName || "Unknown";
  const fullDate = new Date(r.message.timestamp).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const workspaceLabel = assignedWorkspaces.length > 0
    ? assignedWorkspaces.map((ws) => ws.name).join(", ")
    : "None";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Details for ${chatName}`}
      style={modalOverlayStyle}
      onMouseDown={onClose}
    >
      <section
        style={modalPanelStyle}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header style={modalHeaderStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <Avatar name={chatName} />
            <div style={{ minWidth: 0 }}>
              <h2 style={{ margin: 0, fontSize: 18, lineHeight: 1.2, color: "#111", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {chatName}
              </h2>
              <p style={{ margin: "3px 0 0", fontSize: 12, color: "#8A939B", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {fullDate}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            style={iconButtonStyle}
          >
            ×
          </button>
        </header>

        <div style={modalBodyStyle}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <ModeBadge mode={r.mode} />
            <TypeBadge type={r.message.type} />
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
          </div>

          <div style={detailGridStyle}>
            <DetailItem label="Sender" value={r.message.senderName || "Unknown"} />
            <DetailItem label="Chat ID" value={r.message.chatId} mono />
            <DetailItem label="Message ID" value={r.message.id} mono />
            <DetailItem label="Spaces" value={workspaceLabel} />
            <DetailItem label="Score" value={r.score.toFixed(3)} />
          </div>

          <section>
            <h3 style={sectionTitleStyle}>Conversation context</h3>
            {contextLoading ? (
              <p style={{ margin: 0, fontSize: 13, color: "#9AA1A9" }}>Loading…</p>
            ) : (
              <div style={contextListStyle}>
                {(context.length > 0 ? context : [r.message]).map((msg) => {
                  const isFocus = msg.id === r.message.id;
                  return (
                    <div
                      key={msg.id}
                      style={{
                        ...contextItemStyle,
                        background: isFocus ? "#E8F4FB" : "#FAFBFC",
                        borderColor: isFocus ? "#2AABEE" : "#EEF1F4",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 2 }}>
                        <span style={{ fontSize: 12, fontWeight: 600, color: isFocus ? "#2AABEE" : "#555" }}>
                          {msg.senderName || "Unknown"}
                        </span>
                        <span style={{ fontSize: 11, color: "#9AA1A9" }}>
                          {new Date(msg.timestamp).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
                        </span>
                      </div>
                      <div style={{ fontSize: 13, color: "#333", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                        {msg.text || "(No message text)"}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {r.message.attachments.length > 0 && (
            <section>
              <h3 style={sectionTitleStyle}>Files</h3>
              <ul style={plainListStyle}>
                {r.message.attachments.map((file, index) => (
                  <li key={`${file.name}-${index}`} style={listItemStyle}>
                    <span style={{ fontWeight: 600, color: "#222" }}>{file.name}</span>
                    <span style={{ color: "#8A939B" }}>
                      {file.mimeType}{file.sizeBytes ? ` · ${formatBytes(file.sizeBytes)}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {r.message.links.length > 0 && (
            <section>
              <h3 style={sectionTitleStyle}>Links</h3>
              <ul style={plainListStyle}>
                {r.message.links.map((link) => (
                  <li key={link} style={listItemStyle}>
                    <a href={link} target="_blank" rel="noreferrer" style={linkStyle}>
                      {link}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {jumpMessage && (
            <p style={{
              margin: 0,
              fontSize: 12,
              color: jumpState === "error" ? "#C62828" : "#2E7D32",
            }}>
              {jumpMessage}
            </p>
          )}
        </div>

        <footer style={modalFooterStyle}>
          <button
            type="button"
            onClick={onClose}
            style={secondaryButtonStyle}
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => void jumpToTelegram()}
            disabled={jumpState === "jumping"}
            style={primaryButtonStyle}
          >
            {jumpState === "jumping" ? "Opening…" : "Open in Telegram"}
          </button>
        </footer>
      </section>
    </div>
  );
}

function HighlightedText({ text, terms }: { text: string; terms: string[] }): JSX.Element {
  const parts = highlightTerms(text, terms);
  return (
    <>
      {parts.map((part, i) =>
        part.match ? (
          <mark
            key={i}
            style={{
              background: "#FFF3B0",
              color: "inherit",
              padding: 0,
              borderRadius: 2,
            }}
          >
            {part.text}
          </mark>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </>
  );
}

function DetailItem({ label, value, mono = false }: { label: string; value: string; mono?: boolean }): JSX.Element {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 11, color: "#9AA1A9", fontWeight: 700, textTransform: "uppercase", marginBottom: 3 }}>
        {label}
      </div>
      <div style={{
        fontSize: 13,
        color: "#222",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
        fontFamily: mono ? "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" : undefined,
      }}>
        {value}
      </div>
    </div>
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

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unitIndex]}`;
}

const modalOverlayStyle: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 1000,
  background: "rgba(15, 23, 42, 0.34)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 12,
};

const modalPanelStyle: React.CSSProperties = {
  width: "min(92vw, 640px)",
  maxHeight: "calc(100vh - 24px)",
  background: "#fff",
  border: "1px solid #DDE4EA",
  borderRadius: 8,
  boxShadow: "0 12px 36px rgba(0,0,0,0.22)",
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
};

const modalHeaderStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 12,
  padding: "14px 16px",
  borderBottom: "1px solid #EEF1F4",
  flexShrink: 0,
};

const modalBodyStyle: React.CSSProperties = {
  padding: 16,
  overflow: "auto",
  display: "flex",
  flexDirection: "column",
  gap: 14,
};

const modalFooterStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "flex-end",
  gap: 8,
  padding: "12px 16px",
  borderTop: "1px solid #EEF1F4",
  flexShrink: 0,
};

const iconButtonStyle: React.CSSProperties = {
  width: 32,
  height: 32,
  borderRadius: 6,
  border: "1px solid #DDE4EA",
  background: "#fff",
  color: "#6F7A83",
  fontSize: 22,
  lineHeight: 1,
  cursor: "pointer",
  flexShrink: 0,
};

const detailGridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: "10px 14px",
  padding: 12,
  background: "#F8FAFC",
  border: "1px solid #EEF1F4",
  borderRadius: 8,
};

const sectionTitleStyle: React.CSSProperties = {
  margin: "0 0 6px",
  fontSize: 12,
  color: "#6F7A83",
  fontWeight: 700,
  textTransform: "uppercase",
};

const plainListStyle: React.CSSProperties = {
  listStyle: "none",
  padding: 0,
  margin: 0,
  display: "flex",
  flexDirection: "column",
  gap: 6,
};

const listItemStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 2,
  padding: "8px 10px",
  background: "#F8FAFC",
  border: "1px solid #EEF1F4",
  borderRadius: 6,
  fontSize: 13,
  minWidth: 0,
  overflowWrap: "anywhere",
};

const linkStyle: React.CSSProperties = {
  color: "#168AC4",
  textDecoration: "none",
  overflowWrap: "anywhere",
};

const secondaryButtonStyle: React.CSSProperties = {
  border: "1px solid #DDE4EA",
  background: "#fff",
  color: "#44515C",
  borderRadius: 6,
  padding: "8px 12px",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
};

const primaryButtonStyle: React.CSSProperties = {
  border: "none",
  background: "#2AABEE",
  color: "#fff",
  borderRadius: 6,
  padding: "8px 12px",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
};

const contextListStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 6,
  maxHeight: 280,
  overflow: "auto",
};

const contextItemStyle: React.CSSProperties = {
  padding: "8px 10px",
  borderRadius: 6,
  border: "1px solid #EEF1F4",
};
