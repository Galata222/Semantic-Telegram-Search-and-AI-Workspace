import { useDeepIndex } from "../hooks/useDeepIndex.js";

export function IndexChatBar(): JSX.Element {
  const { progress, start, stop, error } = useDeepIndex();
  const running = progress.status === "running";

  return (
    <div style={{
      display: "flex",
      alignItems: "center",
      gap: 8,
      marginTop: 8,
      padding: "6px 8px",
      background: running ? "#E8F4FB" : "#F7F9FA",
      borderRadius: 8,
      border: "1px solid #E8ECF0",
    }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: "#333" }}>
          {running
            ? `Indexing${progress.chatName ? `: ${progress.chatName}` : "…"}`
            : "Index open chat"}
        </div>
        <div style={{ fontSize: 11, color: "#888", marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {error
            ? error
            : running
              ? `${progress.messagesSeen.toLocaleString()} seen · ${progress.rounds} scrolls`
              : progress.status === "done"
                ? `Done — ${progress.messagesSeen.toLocaleString()} messages scanned`
                : progress.status === "cancelled"
                  ? `Stopped — ${progress.messagesSeen.toLocaleString()} messages scanned`
                  : progress.status === "error"
                    ? (progress.error ?? "Indexing failed")
                    : "Scrolls history in the open Telegram chat and indexes what loads"}
        </div>
      </div>
      {running ? (
        <button
          type="button"
          onClick={() => void stop()}
          style={btnStyle("#E53935", "#fff")}
          aria-label="Stop indexing open chat"
        >
          Stop
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void start()}
          style={btnStyle("#2AABEE", "#fff")}
          aria-label="Start indexing open chat"
        >
          Start
        </button>
      )}
    </div>
  );
}

function btnStyle(bg: string, fg: string): React.CSSProperties {
  return {
    flexShrink: 0,
    border: "none",
    borderRadius: 6,
    background: bg,
    color: fg,
    fontSize: 12,
    fontWeight: 600,
    padding: "5px 12px",
    cursor: "pointer",
  };
}
