import { useRef, useState } from "react";
import { useImport } from "../hooks/useImport.js";
import { useExport } from "../hooks/useExport.js";
import type { ImportProgress } from "@telegram-search/core";

export function ImportPanel(): JSX.Element {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <ImportSection />
      <hr style={{ margin: 0, border: "none", borderTop: "1px solid #eee" }} />
      <ExportSection />
    </div>
  );
}

// ── Import ────────────────────────────────────────────────────────────────────

function ImportSection(): JSX.Element {
  const { state, progress, error, startImport, cancelImport, reset } = useImport();
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) startImport(file);
  };

  return (
    <div>
      <SectionHeading>Import</SectionHeading>
      <p style={descStyle}>
        Import a <strong>Telegram Desktop</strong> <code>result.json</code> export
        (Settings → Advanced → Export Data), or restore a backup previously exported
        from this extension. You can cancel mid-import; messages already written stay indexed.
      </p>

      {state === "idle" && (
        <>
          <input
            ref={inputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleFiles}
            style={{ display: "none" }}
          />
          <button onClick={() => inputRef.current?.click()} style={primaryBtn}>
            Select result.json
          </button>
        </>
      )}

      {state === "reading" && <p style={infoStyle}>Reading file…</p>}

      {state === "importing" && (
        <div>
          {progress ? (
            <>
              <ProgressBar value={progress.processed} max={progress.total} />
              <p style={infoStyle}>
                {progress.processed} / {progress.total} messages processed
                {progress.added > 0 && ` · ${progress.added} added`}
                {progress.skipped > 0 && ` · ${progress.skipped} skipped`}
              </p>
            </>
          ) : (
            <p style={infoStyle}>Starting import…</p>
          )}
          <button
            type="button"
            onClick={cancelImport}
            style={{ ...secondaryBtn, marginTop: 10, borderColor: "#E57373", color: "#C62828" }}
            aria-label="Cancel import"
          >
            Cancel import
          </button>
        </div>
      )}

      {state === "done" && progress && (
        <div>
          <p style={{ ...infoStyle, color: progress.cancelled ? "#E65100" : "#2e7d32" }}>
            {progress.cancelled ? "⏹ Import cancelled" : "✓ Import complete"}
            {" — "}
            {progress.added} messages added, {progress.skipped} already indexed
            {progress.errors > 0 && `, ${progress.errors} errors`}
            {progress.cancelled && " (partial import kept)"}
          </p>
          {progress.errorDetails.length > 0 && <ImportErrorDetails progress={progress} />}
          <button onClick={reset} style={secondaryBtn}>Import another file</button>
        </div>
      )}

      {state === "error" && (
        <div>
          <p style={{ ...infoStyle, color: "#c62828" }}>✗ {error}</p>
          <button onClick={reset} style={secondaryBtn}>Try again</button>
        </div>
      )}
    </div>
  );
}

function ImportErrorDetails({ progress }: { progress: ImportProgress }): JSX.Element {
  const [open, setOpen] = useState(false);
  const shown = progress.errorDetails.length < progress.errors
    ? `${progress.errorDetails.length} of ${progress.errors}`
    : `${progress.errorDetails.length}`;

  return (
    <div style={{ marginTop: 6 }}>
      <button onClick={() => setOpen((v) => !v)} style={{ ...linkBtn }}>
        {open ? "Hide" : "View"} error details ({shown})
      </button>
      {open && (
        <ul style={errorListStyle}>
          {progress.errorDetails.map((d, i) => (
            <li key={i} style={errorItemStyle}>
              <span style={{ color: "#888" }}>chat {d.chatId}, message {d.messageId}:</span>{" "}
              {d.reason}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ── Export ────────────────────────────────────────────────────────────────────

function ExportSection(): JSX.Element {
  const { state, result, error, startExport, reset } = useExport();

  return (
    <div>
      <SectionHeading>Export &amp; Backup</SectionHeading>
      <p style={descStyle}>
        Download your entire local index as a JSON file — messages, workspaces,
        and metadata. Embeddings and token caches are excluded to keep the file compact.
      </p>

      {state === "idle" && (
        <button onClick={startExport} style={primaryBtn}>
          Export index
        </button>
      )}

      {state === "exporting" && (
        <p style={infoStyle}>Preparing export…</p>
      )}

      {state === "done" && result && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={successCardStyle}>
            <p style={{ margin: 0, fontSize: 13, color: "#2e7d32", fontWeight: 600 }}>
              ✓ Export downloaded
            </p>
            <p style={{ margin: "4px 0 0", fontSize: 12, color: "#555" }}>
              {result.filename}
            </p>
            <div style={{ display: "flex", gap: 12, marginTop: 8 }}>
              <Stat label="Messages" value={result.messageCount.toLocaleString()} />
              <Stat label="Chats" value={result.chatCount.toLocaleString()} />
              <Stat label="Workspaces" value={result.workspaceCount.toLocaleString()} />
              <Stat label="Size" value={`${result.fileSizeKb} KB`} />
            </div>
          </div>
          <button onClick={reset} style={secondaryBtn}>Export again</button>
        </div>
      )}

      {state === "error" && (
        <div>
          <p style={{ ...infoStyle, color: "#c62828" }}>✗ {error}</p>
          <button onClick={reset} style={secondaryBtn}>Try again</button>
        </div>
      )}
    </div>
  );
}

// ── Shared sub-components ─────────────────────────────────────────────────────

function SectionHeading({ children }: { children: React.ReactNode }): JSX.Element {
  return <h2 style={{ fontSize: 14, margin: "0 0 8px", color: "#111" }}>{children}</h2>;
}

function ProgressBar({ value, max }: { value: number; max: number }): JSX.Element {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div style={{ background: "#e0e0e0", borderRadius: 4, height: 8, overflow: "hidden" }}>
      <div style={{ background: "#0088cc", height: "100%", width: `${pct}%`, transition: "width 0.3s ease" }} />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div>
      <div style={{ fontSize: 11, color: "#888" }}>{label}</div>
      <div style={{ fontSize: 13, fontWeight: 600, color: "#222" }}>{value}</div>
    </div>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const descStyle: React.CSSProperties = { fontSize: 12, color: "#666", margin: "0 0 14px", lineHeight: 1.5 };
const infoStyle: React.CSSProperties = { fontSize: 13, margin: "10px 0 0", color: "#555" };

const primaryBtn: React.CSSProperties = {
  display: "inline-block", padding: "8px 16px",
  background: "#0088cc", color: "#fff",
  border: "none", borderRadius: 6, fontSize: 13, cursor: "pointer",
};

const secondaryBtn: React.CSSProperties = {
  display: "inline-block", padding: "7px 14px",
  background: "#fff", color: "#444",
  border: "1.5px solid #ddd", borderRadius: 6, fontSize: 13, cursor: "pointer",
};

const successCardStyle: React.CSSProperties = {
  background: "#f0faf0", border: "1px solid #c8e6c9",
  borderRadius: 8, padding: "10px 14px",
};

const linkBtn: React.CSSProperties = {
  background: "none", border: "none", padding: 0,
  color: "#0088cc", fontSize: 12, cursor: "pointer", textDecoration: "underline",
};

const errorListStyle: React.CSSProperties = {
  listStyle: "none", margin: "6px 0 0", padding: 0,
  maxHeight: 160, overflowY: "auto",
  display: "flex", flexDirection: "column", gap: 3,
};

const errorItemStyle: React.CSSProperties = {
  fontSize: 11, color: "#c62828", lineHeight: 1.4,
  background: "#fff5f5", border: "1px solid #ffe0e0", borderRadius: 4, padding: "4px 6px",
};
