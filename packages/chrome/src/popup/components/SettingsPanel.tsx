import { useSettings } from "../hooks/useSettings.js";
import { useEmbeddingStatus } from "../hooks/useEmbeddingStatus.js";
import { useGoogleAccount } from "../hooks/useGoogleAccount.js";
import { DataManagement } from "./DataManagement.js";
import { GoogleAccountPanel } from "./GoogleAccountPanel.js";
import { AI_LEVELS } from "@telegram-search/shared";

export function SettingsPanel(): JSX.Element {
  const { settings, update, setSettings } = useSettings();
  const embedStatus = useEmbeddingStatus();
  const { state: googleState, signIn } = useGoogleAccount(setSettings);

  if (!settings) {
    return <p style={{ color: "#999", fontSize: 13 }}>Loading settings…</p>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <Section title="Indexing">
        <Toggle
          label="Enable live indexing"
          description="Index messages as you browse Telegram Web"
          checked={settings.indexingEnabled}
          onChange={(v) => void update({ indexingEnabled: v })}
        />
        <Select
          label="Indexing scope"
          value={settings.indexingScope}
          options={[
            { value: "all", label: "All chats" },
            { value: "active-chats", label: "Active chats only" },
          ]}
          onChange={(v) => void update({ indexingScope: v as "all" | "active-chats" })}
        />
        <NumberInput
          label="Retention"
          description="Days to keep in hot storage before archiving"
          value={settings.retentionDays}
          min={7}
          max={3650}
          onChange={(v) => void update({ retentionDays: v })}
        />
      </Section>

      <Section title="AI Mode">
        <div>
          <label style={labelStyle}>Search intelligence level</label>
          <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
            {[
              { level: AI_LEVELS.LEXICAL, name: "Level 1", desc: "BM25 · Fast" },
              { level: AI_LEVELS.SEMANTIC_RERANK, name: "Level 2", desc: "Semantic rerank" },
              { level: AI_LEVELS.FULL_SEMANTIC, name: "Level 3", desc: "Full semantic" },
            ].map(({ level, name, desc }) => {
              const locked = level > AI_LEVELS.LEXICAL && !settings.googleAccount;
              return (
                <button
                  key={level}
                  onClick={() => (locked ? signIn() : void update({ aiLevel: level }))}
                  disabled={locked && googleState !== "idle"}
                  style={{
                    flex: 1,
                    padding: "6px 4px",
                    border: `1.5px solid ${settings.aiLevel === level ? "#0088cc" : "#ddd"}`,
                    borderRadius: 6,
                    background: settings.aiLevel === level ? "#e8f4fb" : "#fff",
                    color: settings.aiLevel === level ? "#0088cc" : locked ? "#aaa" : "#444",
                    fontSize: 11,
                    cursor: "pointer",
                    opacity: locked ? 0.7 : 1,
                  }}
                >
                  <div style={{ fontWeight: 600 }}>{locked ? `🔒 ${name}` : name}</div>
                  <div style={{ color: "#888" }}>{desc}</div>
                </button>
              );
            })}
          </div>
          {!settings.googleAccount && (
            <p style={{ fontSize: 11, color: "#888", margin: "6px 0 0" }}>
              Level 2 and 3 require signing in with Google — click either to sign in.
            </p>
          )}
        </div>

        {/* Embedding model status — shown when Level 2+ is selected */}
        {settings.aiLevel >= AI_LEVELS.SEMANTIC_RERANK && (
          <EmbeddingStatusCard status={embedStatus} />
        )}
      </Section>

      <Section title="Privacy">
        <Toggle
          label="Cloud features"
          description="Enable cloud AI (summarization, embeddings). Requires opt-in."
          checked={settings.cloudEnabled}
          onChange={(v) => void update({ cloudEnabled: v })}
        />
        {settings.cloudEnabled && (
          <>
            <p style={{ fontSize: 11, color: "#e67e00", margin: "4px 0 0" }}>
              When enabled, selected message text is sent to a cloud AI provider.
            </p>
            <TextInput
              label="Anthropic API key"
              description="Used only for AI-generated summaries. Stored locally, never synced."
              value={settings.claudeApiKey}
              placeholder="sk-ant-…"
              onChange={(v) => void update({ claudeApiKey: v })}
            />
            {!settings.claudeApiKey.trim() && (
              <p style={{ fontSize: 11, color: "#888", margin: "-4px 0 0" }}>
                Without a key, summaries fall back to the local extractive summarizer.
              </p>
            )}
          </>
        )}
      </Section>

      <Section title="Account">
        <GoogleAccountPanel settings={settings} onSettingsChange={setSettings} />
      </Section>

      <Section title="Data">
        <DataManagement />
      </Section>
    </div>
  );
}

// ── Sub-components ───────────────────────────────────────────────────────────

function Section({ title, children }: { title: string; children: React.ReactNode }): JSX.Element {
  return (
    <div>
      <div style={{ fontSize: 11, fontWeight: 700, color: "#888", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 10 }}>
        {title}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>{children}</div>
    </div>
  );
}

function Toggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}): JSX.Element {
  return (
    <label style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", cursor: "pointer" }}>
      <div>
        <div style={{ fontSize: 13 }}>{label}</div>
        {description && <div style={{ fontSize: 11, color: "#888", marginTop: 2 }}>{description}</div>}
      </div>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        style={{ marginLeft: 12, width: 16, height: 16, cursor: "pointer", flexShrink: 0 }}
      />
    </label>
  );
}

function Select({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}): JSX.Element {
  return (
    <div>
      <label style={labelStyle}>{label}</label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{ marginTop: 4, width: "100%", padding: "5px 8px", borderRadius: 5, border: "1px solid #ddd", fontSize: 13 }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </div>
  );
}

function NumberInput({
  label,
  description,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  description?: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}): JSX.Element {
  return (
    <div>
      <label style={labelStyle}>{label}</label>
      {description && <div style={{ fontSize: 11, color: "#888", marginBottom: 4 }}>{description}</div>}
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ width: "100%", padding: "5px 8px", borderRadius: 5, border: "1px solid #ddd", fontSize: 13, boxSizing: "border-box" }}
      />
    </div>
  );
}

function TextInput({
  label,
  description,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  description?: string;
  value: string;
  placeholder?: string;
  onChange: (v: string) => void;
}): JSX.Element {
  return (
    <div>
      <label style={labelStyle}>{label}</label>
      {description && <div style={{ fontSize: 11, color: "#888", marginBottom: 4 }}>{description}</div>}
      <input
        type="password"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        style={{ width: "100%", padding: "5px 8px", borderRadius: 5, border: "1px solid #ddd", fontSize: 13, boxSizing: "border-box" }}
      />
    </div>
  );
}

const labelStyle: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: "#444" };

// ── Embedding status card ─────────────────────────────────────────────────────

import type { EmbeddingStatus } from "../hooks/useEmbeddingStatus.js";

function EmbeddingStatusCard({ status }: { status: EmbeddingStatus }): JSX.Element {
  const { activated, modelReady, modelLoading, loadError, device, pendingCount } = status;

  let bg = "#f0faf0";
  let border = "#c8e6c9";
  let icon = "✓";
  let headline = "Embedding model ready";
  const backendLabel = device === "webgpu" ? " · GPU-accelerated" : device === "wasm" ? " · CPU (WASM)" : "";
  let detail = (pendingCount > 0
    ? `${pendingCount.toLocaleString()} messages queued for embedding`
    : "All messages embedded") + backendLabel;

  if (!activated) {
    bg = "#f5f5f5"; border = "#e0e0e0"; icon = "⏳";
    headline = "Activating…";
    detail = "Reload the extension if this persists";
  } else if (loadError) {
    bg = "#fff3f3"; border = "#ffcdd2"; icon = "✗";
    headline = "Model failed to load";
    detail = loadError;
  } else if (modelLoading) {
    bg = "#fff8ec"; border = "#ffe0b2"; icon = "⬇";
    headline = "Downloading embedding model";
    detail = "~23 MB · cached after first download · may take a moment";
  } else if (!modelReady) {
    bg = "#fff8ec"; border = "#ffe0b2"; icon = "⏳";
    headline = "Loading model into memory…";
    detail = "First search will be a few seconds slower";
  }

  return (
    <div style={{
      marginTop: 4, padding: "8px 10px",
      background: bg, border: `1px solid ${border}`,
      borderRadius: 7, fontSize: 12,
    }}>
      <div style={{ fontWeight: 600, color: "#333", marginBottom: 2 }}>
        <span style={{ marginRight: 5 }}>{icon}</span>{headline}
      </div>
      <div style={{ color: "#666", lineHeight: 1.4 }}>{detail}</div>
      {modelLoading && (
        <div style={{ marginTop: 6, height: 4, background: "#e0e0e0", borderRadius: 2, overflow: "hidden" }}>
          <div style={{
            height: "100%", width: "40%", background: "#f57c00",
            animation: "pulse 1.5s ease-in-out infinite",
            borderRadius: 2,
          }} />
        </div>
      )}
    </div>
  );
}
