import { useSettings } from "../hooks/useSettings.js";
import { AI_LEVELS } from "@telegram-search/shared";

export function SettingsPanel(): JSX.Element {
  const { settings, update } = useSettings();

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
            ].map(({ level, name, desc }) => (
              <button
                key={level}
                onClick={() => void update({ aiLevel: level })}
                style={{
                  flex: 1,
                  padding: "6px 4px",
                  border: `1.5px solid ${settings.aiLevel === level ? "#0088cc" : "#ddd"}`,
                  borderRadius: 6,
                  background: settings.aiLevel === level ? "#e8f4fb" : "#fff",
                  color: settings.aiLevel === level ? "#0088cc" : "#444",
                  fontSize: 11,
                  cursor: "pointer",
                }}
              >
                <div style={{ fontWeight: 600 }}>{name}</div>
                <div style={{ color: "#888" }}>{desc}</div>
              </button>
            ))}
          </div>
        </div>
      </Section>

      <Section title="Privacy">
        <Toggle
          label="Cloud features"
          description="Enable cloud AI (summarization, embeddings). Requires opt-in."
          checked={settings.cloudEnabled}
          onChange={(v) => void update({ cloudEnabled: v })}
        />
        {settings.cloudEnabled && (
          <p style={{ fontSize: 11, color: "#e67e00", margin: "4px 0 0" }}>
            When enabled, selected message text is sent to a cloud AI provider.
          </p>
        )}
      </Section>

      <Section title="Data">
        <button
          onClick={() => {
            if (confirm("Clear all indexed data? This cannot be undone.")) {
              void chrome.runtime.sendMessage({ type: "CLEAR_ALL_DATA" });
            }
          }}
          style={{
            padding: "7px 14px",
            border: "1.5px solid #e53935",
            borderRadius: 6,
            background: "#fff",
            color: "#e53935",
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          Clear all indexed data
        </button>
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

const labelStyle: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: "#444" };
