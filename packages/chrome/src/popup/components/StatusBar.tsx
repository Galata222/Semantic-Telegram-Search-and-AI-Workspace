import { useStats } from "../hooks/useStats.js";

export function StatusBar(): JSX.Element {
  const { stats } = useStats(15_000);

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "4px 16px",
        fontSize: 11,
        color: "#888",
        borderTop: "1px solid #f0f0f0",
        background: "#fafafa",
      }}
    >
      <span>
        {stats
          ? `${stats.totalMessages.toLocaleString()} messages · ${stats.totalChats} chats indexed`
          : "Loading…"}
      </span>
      <span style={{ color: "#aaa" }}>Level 1 · BM25</span>
    </div>
  );
}
