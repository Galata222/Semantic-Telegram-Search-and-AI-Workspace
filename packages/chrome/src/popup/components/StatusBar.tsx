import { useStats } from "../hooks/useStats.js";
import { useSettings } from "../hooks/useSettings.js";
import { useExtractorHealth } from "../hooks/useExtractorHealth.js";
import { useEmbeddingStatus } from "../hooks/useEmbeddingStatus.js";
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
  const health = useExtractorHealth(20_000);
  const embed = useEmbeddingStatus();

  const modeLabel =
    !settings ? "…"
    : settings.aiLevel >= AI_LEVELS.FULL_SEMANTIC ? "Full AI"
    : settings.aiLevel >= AI_LEVELS.SEMANTIC_RERANK ? "Semantic"
    : "BM25";

  const pct = stats ? storagePct(stats.usageBytes, stats.quotaBytes) : null;
  const isWarn = pct !== null && pct >= WARN_PCT && pct < CRIT_PCT;
  const isCrit = pct !== null && pct >= CRIT_PCT;
  const barColor = isCrit ? "#E53935" : isWarn ? "#F57C00" : "#2AABEE";
  const showBar = pct !== null && pct > 5;
  const healthBad = health !== null && !health.ok && health.chatContextFound;
  const showEmbedPending =
    settings !== null &&
    settings.aiLevel >= AI_LEVELS.SEMANTIC_RERANK &&
    embed.pendingCount > 0;

  return (
    <div style={{ borderTop: "1px solid #F0F2F5", background: "#FAFBFC", flexShrink: 0 }} role="status" aria-live="polite">
      {showBar && (
        <div style={{ height: 2, background: "#E8ECF0", position: "relative" }} aria-hidden="true">
          <div
            style={{
              position: "absolute", left: 0, top: 0, height: "100%",
              width: `${pct}%`, background: barColor,
              transition: "width 0.4s ease, background 0.3s",
            }}
          />
        </div>
      )}

      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "6px 3%", fontSize: 12, color: "#9AA1A9",
      }}>
        <span title={health?.reason}>
          {stats
            ? `${stats.totalMessages.toLocaleString()} msgs · ${stats.totalChats} chats`
            : "Loading…"}
          {healthBad ? " · extractor issue" : ""}
          {showEmbedPending
            ? ` · ${embed.pendingCount.toLocaleString()} embedding${embed.pendingCount === 1 ? "" : "s"}`
            : embed.activated && embed.modelLoading
              ? " · loading model…"
              : ""}
        </span>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {pct !== null && (
            <span
              style={{
                fontWeight: isWarn || isCrit ? 600 : 400,
                color: isCrit ? "#E53935" : isWarn ? "#F57C00" : "#C5C9CE",
              }}
              title={
                stats?.usageBytes && stats?.quotaBytes
                  ? `${fmtBytes(stats.usageBytes)} used of ${fmtBytes(stats.quotaBytes)}`
                  : `Storage ${pct}% used`
              }
            >
              {isCrit ? "⚠ " : ""}{pct}% storage
            </span>
          )}
          <span style={{
            color: "#2AABEE",
            fontWeight: 500,
            background: "#E8F4FB",
            borderRadius: 5,
            padding: "1px 6px",
            fontSize: 11,
          }}>
            {modeLabel}
          </span>
        </div>
      </div>

      {(isWarn || isCrit) && (
        <div style={{
          padding: "4px 3% 6px",
          fontSize: 12,
          background: isCrit ? "#FFF3F3" : "#FFFBEC",
          color: isCrit ? "#C62828" : "#E65100",
          borderTop: `1px solid ${isCrit ? "#FFCDD2" : "#FFE0B2"}`,
        }}>
          {isCrit
            ? `⚠ Storage ${pct}% full — delete old chats or clear data to continue indexing.`
            : `Storage ${pct}% used — consider removing unused chat indexes.`}
        </div>
      )}
    </div>
  );
}
