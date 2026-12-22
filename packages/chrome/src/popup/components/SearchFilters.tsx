import { useState, useEffect } from "react";
import type { Workspace } from "@telegram-search/core";
import type { SearchFilterState } from "../hooks/useSearch.js";

type ChatInfo = {
  readonly id: string;
  readonly name: string;
  readonly messageCount?: number;
};

const MESSAGE_TYPES = [
  { value: "text",     label: "Text"  },
  { value: "photo",    label: "Photo" },
  { value: "document", label: "File"  },
  { value: "link",     label: "Link"  },
  { value: "voice",    label: "Voice" },
  { value: "video",    label: "Video" },
] as const;

interface Props {
  filters: SearchFilterState;
  onChange: (f: SearchFilterState) => void;
  activeCount: number;
}

export function SearchFilters({ filters, onChange, activeCount }: Props): JSX.Element {
  const [open, setOpen] = useState(false);
  const [chats, setChats] = useState<ChatInfo[]>([]);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [senders, setSenders] = useState<string[]>([]);
  const [chatSearch, setChatSearch] = useState("");

  useEffect(() => {
    chrome.runtime
      .sendMessage({ type: "GET_CHATS" })
      .then((res: unknown) => {
        const r = res as { ok: boolean; result: ChatInfo[] };
        if (r.ok) setChats(r.result.map(normalizeChatInfo));
      })
      .catch(() => {});

    chrome.runtime
      .sendMessage({ type: "LIST_WORKSPACES" })
      .then((res: unknown) => {
        const r = res as { ok: boolean; result: Workspace[] };
        if (r.ok) setWorkspaces(r.result);
      })
      .catch(() => {});

    chrome.runtime
      .sendMessage({ type: "GET_SENDERS" })
      .then((res: unknown) => {
        const r = res as { ok: boolean; result: string[] };
        if (r.ok) setSenders(r.result);
      })
      .catch(() => {});
  }, []);

  const set = (patch: Partial<SearchFilterState>) => onChange({ ...filters, ...patch });

  const clearAll = () =>
    onChange({
      chatIds: [],
      workspaceIds: [],
      messageTypes: [],
      senderNames: [],
      dateFrom: undefined,
      dateTo: undefined,
    });

  const toggleType = (type: string) => {
    const next = filters.messageTypes.includes(type)
      ? filters.messageTypes.filter((t) => t !== type)
      : [...filters.messageTypes, type];
    set({ messageTypes: next });
  };

  const toggleChat = (id: string) => {
    const next = filters.chatIds.includes(id)
      ? filters.chatIds.filter((c) => c !== id)
      : [...filters.chatIds, id];
    set({ chatIds: next });
  };

  const filteredChats = chats.filter((chat) =>
    chat.name.toLowerCase().includes(chatSearch.trim().toLowerCase())
  );

  const toggleWorkspace = (id: string) => {
    const next = filters.workspaceIds.includes(id)
      ? filters.workspaceIds.filter((w) => w !== id)
      : [...filters.workspaceIds, id];
    set({ workspaceIds: next });
  };

  const toggleSender = (name: string) => {
    const next = filters.senderNames.includes(name)
      ? filters.senderNames.filter((s) => s !== name)
      : [...filters.senderNames, name];
    set({ senderNames: next });
  };

  return (
    <div style={{ marginTop: 7 }}>
      {/* Toggle row */}
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <button
          onClick={() => setOpen((o) => !o)}
          style={toggleBtnStyle}
          aria-expanded={open}
          aria-controls="tgs-search-filters"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
            <line x1="4" y1="6" x2="20" y2="6"/>
            <line x1="8" y1="12" x2="16" y2="12"/>
            <line x1="12" y1="18" x2="12" y2="18" strokeWidth="3"/>
          </svg>
          Filters
          {activeCount > 0 && (
            <span style={{
              background: "#2AABEE", color: "#fff", borderRadius: 8,
              fontSize: 10, fontWeight: 700, padding: "1px 5px", marginLeft: 2,
            }}>
              {activeCount}
            </span>
          )}
        </button>
        {activeCount > 0 && (
          <button onClick={clearAll} style={clearBtnStyle}>
            Clear all
          </button>
        )}
      </div>

      {/* Collapsible panel */}
      {open && (
        <div
          id="tgs-search-filters"
          style={{
            marginTop: 8,
            padding: "10px 12px",
            border: "1px solid #E8ECF0",
            borderRadius: 10,
            background: "#FAFBFC",
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
        >
          {/* Message type pills */}
          <FilterSection label="Type">
            <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }} role="group" aria-label="Message types">
              {MESSAGE_TYPES.map(({ value, label }) => (
                <Pill
                  key={value}
                  label={label}
                  active={filters.messageTypes.includes(value)}
                  onClick={() => toggleType(value)}
                />
              ))}
            </div>
          </FilterSection>

          {/* Date range */}
          <FilterSection label="Date range">
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <DateInput label="From" value={filters.dateFrom} onChange={(v) => set({ dateFrom: v })} />
              <span style={{ color: "#C5C9CE", fontSize: 12 }} aria-hidden="true">→</span>
              <DateInput label="To" value={filters.dateTo} onChange={(v) => set({ dateTo: v })} />
            </div>
          </FilterSection>

          {/* Chat filter */}
          {chats.length > 0 && (
            <FilterSection label="Chats">
              {chats.length > 5 && (
                <input
                  type="text"
                  value={chatSearch}
                  onChange={(e) => setChatSearch(e.target.value)}
                  placeholder="Search chats…"
                  aria-label="Search chats"
                  style={chatSearchInputStyle}
                />
              )}
              <div style={{ maxHeight: 100, overflowY: "auto", display: "flex", flexDirection: "column", gap: 1 }}>
                {filteredChats.map((chat) => (
                  <CheckRow
                    key={chat.id}
                    label={chat.name}
                    detail={getChatDetail(chat)}
                    title={`${chat.name} (${chat.id})`}
                    checked={filters.chatIds.includes(chat.id)}
                    onChange={() => toggleChat(chat.id)}
                  />
                ))}
                {filteredChats.length === 0 && (
                  <p style={{ margin: "4px 0", fontSize: 12, color: "#9AA1A9" }}>No chats match "{chatSearch}".</p>
                )}
              </div>
            </FilterSection>
          )}

          {/* Sender filter */}
          {senders.length > 0 && (
            <FilterSection label="Senders">
              <div style={{ maxHeight: 100, overflowY: "auto", display: "flex", flexDirection: "column", gap: 1 }}>
                {senders.map((name) => (
                  <CheckRow
                    key={name}
                    label={name}
                    checked={filters.senderNames.includes(name)}
                    onChange={() => toggleSender(name)}
                  />
                ))}
              </div>
            </FilterSection>
          )}

          {/* Workspace filter */}
          {workspaces.length > 0 && (
            <FilterSection label="Workspaces">
              <div style={{ maxHeight: 100, overflowY: "auto", display: "flex", flexDirection: "column", gap: 1 }}>
                {workspaces.map((ws) => (
                  <CheckRow key={ws.id} label={ws.name} checked={filters.workspaceIds.includes(ws.id)} onChange={() => toggleWorkspace(ws.id)} />
                ))}
              </div>
            </FilterSection>
          )}

          {workspaces.length === 0 && chats.length === 0 && senders.length === 0 && (
            <p style={{ margin: 0, fontSize: 12, color: "#9AA1A9" }}>
              Index some messages to see chat, sender, and workspace filters.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function normalizeChatInfo(chat: ChatInfo): ChatInfo {
  const id = chat.id.trim();
  const name = chat.name.trim();
  return {
    ...chat,
    id,
    name: name.length > 0 && !isChatIdLabel(name, id) ? name : formatChatFallback(id),
  };
}

function isChatIdLabel(name: string, chatId: string): boolean {
  const normalize = (value: string) => value.trim().replace(/^@/, "").toLowerCase();
  return normalize(name) === normalize(chatId);
}

function formatChatFallback(chatId: string): string {
  if (!chatId) return "Unknown chat";
  if (/^-?\d+$/.test(chatId)) return "Unknown chat";
  return chatId.startsWith("@") ? chatId : `@${chatId}`;
}

function getChatDetail(chat: ChatInfo): string | undefined {
  if (chat.name === "Unknown chat") return chat.id;
  if (chat.messageCount !== undefined) {
    return `${chat.messageCount.toLocaleString()} ${chat.messageCount === 1 ? "message" : "messages"}`;
  }
  return undefined;
}

function FilterSection({ label, children }: { label: string; children: React.ReactNode }): JSX.Element {
  return (
    <div>
      <div style={{ fontSize: 11, fontWeight: 700, color: "#9AA1A9", textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 6 }}>
        {label}
      </div>
      {children}
    </div>
  );
}

function Pill({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={{
        padding: "3px 11px",
        borderRadius: 14,
        border: `1.5px solid ${active ? "#2AABEE" : "#DDE1E7"}`,
        background: active ? "#E8F4FB" : "#fff",
        color: active ? "#2AABEE" : "#555",
        fontSize: 13,
        cursor: "pointer",
        fontWeight: active ? 600 : 400,
        transition: "all 0.15s",
      }}
    >
      {label}
    </button>
  );
}

function CheckRow({
  label,
  detail,
  title,
  checked,
  onChange,
}: {
  label: string;
  detail?: string | undefined;
  title?: string | undefined;
  checked: boolean;
  onChange: () => void;
}): JSX.Element {
  return (
    <label style={{ display: "flex", gap: 7, alignItems: "center", cursor: "pointer", padding: "3px 0" }}>
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        style={{ width: 13, height: 13, cursor: "pointer", flexShrink: 0, accentColor: "#2AABEE" }}
      />
      <span
        style={{ minWidth: 0, flex: 1, display: "flex", flexDirection: "column", gap: 1, lineHeight: 1.2 }}
        title={title ?? label}
      >
        <span style={{ fontSize: 13, color: "#333", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {label}
        </span>
        {detail && (
          <span style={{ fontSize: 11, color: "#9AA1A9", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {detail}
          </span>
        )}
      </span>
    </label>
  );
}

function DateInput({ label, value, onChange }: { label: string; value: number | undefined; onChange: (v: number | undefined) => void }): JSX.Element {
  const dateStr = value !== undefined ? new Date(value).toISOString().slice(0, 10) : "";
  return (
    <div style={{ flex: 1 }}>
      <label style={{ fontSize: 11, color: "#9AA1A9", display: "block", marginBottom: 3 }}>{label}</label>
      <input
        type="date"
        value={dateStr}
        onChange={(e) => {
          const d = e.target.value ? new Date(e.target.value).getTime() : undefined;
          onChange(d);
        }}
        style={{
          width: "100%", fontSize: 13, padding: "5px 7px",
          border: "1px solid #DDE1E7", borderRadius: 7,
          boxSizing: "border-box", color: "#333", outline: "none",
          accentColor: "#2AABEE",
        }}
      />
    </div>
  );
}

const toggleBtnStyle: React.CSSProperties = {
  background: "none",
  border: "1px solid #DDE1E7",
  borderRadius: 8,
  padding: "5px 11px",
  fontSize: 13,
  color: "#555",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  gap: 5,
};

const chatSearchInputStyle: React.CSSProperties = {
  width: "100%",
  fontSize: 12,
  padding: "5px 8px",
  border: "1px solid #DDE1E7",
  borderRadius: 7,
  boxSizing: "border-box",
  color: "#333",
  outline: "none",
  marginBottom: 6,
};

const clearBtnStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  fontSize: 12,
  color: "#2AABEE",
  cursor: "pointer",
  padding: "2px 4px",
  textDecoration: "underline",
};
