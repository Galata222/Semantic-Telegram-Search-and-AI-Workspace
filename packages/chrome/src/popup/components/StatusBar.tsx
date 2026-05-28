import { useStats } from "../hooks/useStats.js";
import { useSettings } from "../hooks/useSettings.js";
import { AI_LEVELS } from "@telegram-search/shared";

const WARN_PCT = 70;
const CRIT_PCT = 90;

function storagePct(usageBytes?: number, quotaBytes?: number): number | null {
  if (!usageBytes || !quotaBytes || quotaBytes === 0) return null;
  return Math.min(100, Math.round((usageBytes / quotaBytes) * 100));
}

function fmtBytes(bytes: number): string {
  if (bytes >= 1_073_741_824) return `${(bytes / 1_073_741_824).toFixed(1)} GB`;
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(0)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

export function StatusBar(): JSX.Element {
  const { stats } = useStats(15_000);
  const { settings } = useSettings();

  const modeLabel =
    !settings ? "…"
    : settings.aiLevel >= AI_LEVELS.FULL_SEMANTIC ? "Full AI"
    : settings.aiLevel >= AI_LEVELS.SEMANTIC_RERANK ? "Semantic"
    : "BM25";

  const pct = stats ? storagePct(stats.usageBytes, stats.quotaBytes) : null;
  const isWarn = pct !== null && pct >= WARN_PCT && pct < CRIT_PCT;
  const isCrit = pct !== null && pct >= CRIT_PCT;

  const barColor = isCrit ? "#e53935" : isWarn ? "#f57c00" : "#0088cc";
  const showBar = pct !== null && pct > 10;

  return (
    <div style={{ borderTop: "1px solid #f0f0f0", background: "#fafafa" }}>
      {/* Storage fill bar — only shown when usage data is available */}
      {showBar && (
        <div style={{ height: 2, background: "#e0e0e0", position: "relative" }}>
          <div
            style={{
              position: "absolute", left: 0, top: 0, height: "100%",
              width: `${pct}%`, background: barColor,
              transition: "width 0.4s ease, background 0.3s",
            }}
          />
        </div>
      )}

      <div
        style={{
          display: "flex", alignItems: "center", justifyContent: "space-between",
          padding: "4px 16px", fontSize: 11, color: "#888",
        }}
      >
        <span>
          {stats
            ? `${stats.totalMessages.toLocaleString()} msgs · ${stats.totalChats} chats`
            : "Loading…"}
        </span>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {/* Storage pressure indicator */}
          {pct !== null && (
            <span
              style={{
                fontWeight: isWarn || isCrit ? 600 : 400,
                color: isCrit ? "#e53935" : isWarn ? "#f57c00" : "#aaa",
              }}
              title={
                stats?.usageBytes && stats?.quotaBytes
                  ? `${fmtBytes(stats.usageBytes)} used of ${fmtBytes(stats.quotaBytes)}`
                  : `Storage ${pct}% used`
              }
            >
              {isCrit ? "⚠ " : isWarn ? "◐ " : ""}{pct}% storage
            </span>
          )}
          <span style={{ color: "#aaa" }}>{modeLabel}</span>
        </div>
      </div>

      {/* Inline warning row when approaching limit */}
      {(isWarn || isCrit) && (
        <div
          style={{
            padding: "3px 16px 4px",
            fontSize: 11,
            background: isCrit ? "#fff3f3" : "#fff8ec",
            color: isCrit ? "#c62828" : "#e65100",
            borderTop: `1px solid ${isCrit ? "#ffcdd2" : "#ffe0b2"}`,
          }}
        >
          {isCrit
            ? `⚠ Storage ${pct}% full — delete old chats or clear data to continue indexing.`
            : `Storage ${pct}% used — consider removing unused chat indexes.`}
        </div>
      )}
    </div>
  );
}
