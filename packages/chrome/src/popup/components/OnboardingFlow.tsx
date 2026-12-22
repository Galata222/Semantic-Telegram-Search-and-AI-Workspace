import { useState } from "react";
import type { Settings } from "../../storage/settings-store.js";

interface Props {
  onComplete: (patch: Partial<Settings>) => void;
}

const TOTAL_STEPS = 5;

export function OnboardingFlow({ onComplete }: Props): JSX.Element {
  const [step, setStep] = useState(0);
  const [selectedLevel, setSelectedLevel] = useState<1 | 2 | 3>(1);

  const next = () => setStep((s) => Math.min(s + 1, TOTAL_STEPS - 1));
  const back = () => setStep((s) => Math.max(s - 1, 0));
  const finish = () => onComplete({ onboardingComplete: true, aiLevel: selectedLevel });

  return (
    <div style={containerStyle}>
      <ProgressBar current={step} total={TOTAL_STEPS} />

      <div style={bodyStyle}>
        {step === 0 && <StepWelcome />}
        {step === 1 && <StepHowItWorks />}
        {step === 2 && <StepPermissions />}
        {step === 3 && <StepPrivacy />}
        {step === 4 && (
          <StepAiMode selected={selectedLevel} onChange={setSelectedLevel} />
        )}
      </div>

      <footer style={footerStyle}>
        {step > 0 ? (
          <button onClick={back} style={secondaryBtnStyle}>
            Back
          </button>
        ) : (
          <span />
        )}

        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {step < TOTAL_STEPS - 1 && (
            <button onClick={finish} style={skipStyle}>
              Skip setup
            </button>
          )}
          {step < TOTAL_STEPS - 1 ? (
            <button onClick={next} style={primaryBtnStyle}>
              Next
            </button>
          ) : (
            <button onClick={finish} style={primaryBtnStyle}>
              Start indexing
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}

// ── Steps ─────────────────────────────────────────────────────────────────────

function StepWelcome(): JSX.Element {
  return (
    <div style={stepStyle}>
      <div style={iconStyle}>⚡</div>
      <h2 style={headingStyle}>Welcome to ChatSearch</h2>
      <p style={bodyTextStyle}>
        Your privacy-first AI knowledge layer for Telegram Web. Search your
        entire conversation history by meaning, not just keywords — with all
        data stored locally on your device.
      </p>
      <ul style={featureListStyle}>
        <li style={featureItemStyle}>
          <Dot color="#0088cc" />
          Instant keyword search across chats in many languages
        </li>
        <li style={featureItemStyle}>
          <Dot color="#0088cc" />
          Optional semantic AI — understand intent, not just words
        </li>
        <li style={featureItemStyle}>
          <Dot color="#0088cc" />
          Workspaces to organise messages, files and links
        </li>
        <li style={featureItemStyle}>
          <Dot color="#0088cc" />
          No account required — works fully offline by default
        </li>
      </ul>
    </div>
  );
}

function StepHowItWorks(): JSX.Element {
  return (
    <div style={stepStyle}>
      <div style={iconStyle}>⚙️</div>
      <h2 style={headingStyle}>How it works</h2>
      <p style={bodyTextStyle}>
        As you browse Telegram Web, the extension silently reads visible
        messages and builds a local search index. No scraping, no automation —
        only what you naturally see.
      </p>
      <div style={stepsListStyle}>
        <Step number={1} text="Open any chat in Telegram Web" />
        <Step number={2} text="Messages are parsed and stored locally in your browser" />
        <Step number={3} text="Search from the extension panel — results appear in milliseconds" />
        <Step number={4} text="Import a Telegram export to index your full history instantly" />
      </div>
      <p style={{ ...bodyTextStyle, marginTop: 14, fontSize: 12, color: "#888" }}>
        Indexing runs in the background and never interrupts your workflow.
      </p>
    </div>
  );
}

function StepPermissions(): JSX.Element {
  return (
    <div style={stepStyle}>
      <div style={iconStyle}>🔐</div>
      <h2 style={headingStyle}>What this extension accesses</h2>
      <p style={bodyTextStyle}>
        We request only what is strictly necessary. Here is exactly what the
        extension does and does not touch.
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <PermRow allowed text="Message text visible in your active browser tab (web.telegram.org only)" />
        <PermRow allowed text="Browser local storage — to save your index on-device" />
        <PermRow allowed={false} text="Your Telegram session token or credentials" />
        <PermRow allowed={false} text="Background content — only what you can see" />
        <PermRow allowed={false} text="Any data sent to external servers by default" />
      </div>
      <p style={{ ...bodyTextStyle, marginTop: 14, fontSize: 12, color: "#888" }}>
        The extension only runs on <strong>web.telegram.org</strong> and has no
        access to other sites.
      </p>
    </div>
  );
}

function StepPrivacy(): JSX.Element {
  return (
    <div style={stepStyle}>
      <div style={iconStyle}>🛡️</div>
      <h2 style={headingStyle}>Your privacy, by design</h2>
      <p style={bodyTextStyle}>
        Local-first means your data never leaves your machine unless you
        explicitly choose a cloud feature.
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <PrivacyCard
          icon="💾"
          title="Stored locally"
          body="All messages, embeddings and workspace data live in your browser's IndexedDB — not on any server."
        />
        <PrivacyCard
          icon="🔒"
          title="Encrypted archives"
          body="Older indexed data is compressed and encrypted with AES-GCM before being stored on disk."
        />
        <PrivacyCard
          icon="☁️"
          title="Cloud is opt-in"
          body="AI summarisation and semantic embeddings via cloud are disabled by default. You enable them in Settings."
        />
        <PrivacyCard
          icon="🗑️"
          title="Delete anytime"
          body="You can wipe the entire index — or individual chats — from the Settings tab at any time."
        />
      </div>
    </div>
  );
}

function StepAiMode({
  selected,
  onChange,
}: {
  selected: 1 | 2 | 3;
  onChange: (v: 1 | 2 | 3) => void;
}): JSX.Element {
  return (
    <div style={stepStyle}>
      <div style={iconStyle}>🤖</div>
      <h2 style={headingStyle}>Choose your search mode</h2>
      <p style={bodyTextStyle}>
        You can change this at any time in Settings. Start with Level 1 if
        you're unsure — it works instantly with no extra setup. Levels 2 and 3
        use an on-device embedding model, downloaded the first time you enable them.
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <AiCard
          level={1}
          selected={selected}
          onClick={() => onChange(1)}
          title="Level 1 — Fast keyword search"
          badge="Recommended"
          badgeColor="#0088cc"
          points={[
            "BM25 ranking — instant results",
            "Works on any device, no AI model needed",
            "Keyword search across many languages",
          ]}
        />
        <AiCard
          level={2}
          selected={selected}
          onClick={() => onChange(2)}
          title="Level 2 — Semantic reranking"
          badge="On-device"
          badgeColor="#2e7d32"
          points={[
            "BM25 results reranked by meaning",
            "Requires local multilingual embedding model",
            "Finds related messages across languages",
          ]}
        />
        <AiCard
          level={3}
          selected={selected}
          onClick={() => onChange(3)}
          title="Level 3 — Full semantic search"
          badge="On-device"
          badgeColor="#2e7d32"
          points={[
            "Pure vector search — understands intent",
            "Requires WebGPU or ONNX acceleration",
            "Most powerful, highest resource usage",
          ]}
        />
      </div>
    </div>
  );
}

// ── Small reusable pieces ─────────────────────────────────────────────────────

function ProgressBar({ current, total }: { current: number; total: number }): JSX.Element {
  return (
    <div style={{ padding: "14px 20px 0", display: "flex", gap: 4 }}>
      {Array.from({ length: total }).map((_, i) => (
        <div
          key={i}
          style={{
            flex: 1,
            height: 3,
            borderRadius: 2,
            background: i <= current ? "#0088cc" : "#e0e0e0",
            transition: "background 0.2s",
          }}
        />
      ))}
    </div>
  );
}

function Dot({ color }: { color: string }): JSX.Element {
  return (
    <span style={{ width: 7, height: 7, borderRadius: "50%", background: color, display: "inline-block", flexShrink: 0, marginTop: 4 }} />
  );
}

function Step({ number, text }: { number: number; text: string }): JSX.Element {
  return (
    <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
      <div style={{
        width: 22, height: 22, borderRadius: "50%", background: "#0088cc",
        color: "#fff", fontSize: 11, fontWeight: 700,
        display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
      }}>
        {number}
      </div>
      <span style={{ fontSize: 13, color: "#333", paddingTop: 3 }}>{text}</span>
    </div>
  );
}

function PermRow({ allowed, text }: { allowed: boolean; text: string }): JSX.Element {
  return (
    <div style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 13 }}>
      <span style={{ fontSize: 15, flexShrink: 0, lineHeight: 1.3 }}>{allowed ? "✅" : "🚫"}</span>
      <span style={{ color: "#333" }}>{text}</span>
    </div>
  );
}

function PrivacyCard({ icon, title, body }: { icon: string; title: string; body: string }): JSX.Element {
  return (
    <div style={{ display: "flex", gap: 10, background: "#f8f9fa", borderRadius: 8, padding: "10px 12px" }}>
      <span style={{ fontSize: 18, flexShrink: 0 }}>{icon}</span>
      <div>
        <div style={{ fontSize: 13, fontWeight: 600, color: "#222", marginBottom: 2 }}>{title}</div>
        <div style={{ fontSize: 12, color: "#666", lineHeight: 1.4 }}>{body}</div>
      </div>
    </div>
  );
}

function AiCard({
  level, selected, onClick, title, badge, badgeColor, points,
}: {
  level: 1 | 2 | 3;
  selected: 1 | 2 | 3;
  onClick: () => void;
  title: string;
  badge: string;
  badgeColor: string;
  points: string[];
}): JSX.Element {
  const isSelected = selected === level;
  return (
    <button
      onClick={onClick}
      style={{
        textAlign: "left", border: `2px solid ${isSelected ? "#0088cc" : "#ddd"}`,
        borderRadius: 8, padding: "10px 12px", background: isSelected ? "#e8f4fb" : "#fff",
        cursor: "pointer", width: "100%",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: isSelected ? "#0088cc" : "#222" }}>{title}</span>
        <span style={{ fontSize: 10, fontWeight: 700, color: "#fff", background: badgeColor, borderRadius: 4, padding: "2px 6px" }}>
          {badge}
        </span>
      </div>
      <ul style={{ margin: 0, paddingLeft: 14 }}>
        {points.map((p) => (
          <li key={p} style={{ fontSize: 11, color: "#666", lineHeight: 1.5 }}>{p}</li>
        ))}
      </ul>
    </button>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const containerStyle: React.CSSProperties = {
  width: 420, minHeight: 540,
  fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  display: "flex", flexDirection: "column",
};

const bodyStyle: React.CSSProperties = {
  flex: 1, overflowY: "auto", padding: "12px 20px 0",
};

const footerStyle: React.CSSProperties = {
  display: "flex", justifyContent: "space-between", alignItems: "center",
  padding: "14px 20px 18px", borderTop: "1px solid #eee",
};

const stepStyle: React.CSSProperties = {
  display: "flex", flexDirection: "column", gap: 10,
};

const iconStyle: React.CSSProperties = {
  fontSize: 32, lineHeight: 1,
};

const headingStyle: React.CSSProperties = {
  margin: "2px 0 0", fontSize: 17, fontWeight: 700, color: "#111",
};

const bodyTextStyle: React.CSSProperties = {
  margin: 0, fontSize: 13, color: "#444", lineHeight: 1.55,
};

const featureListStyle: React.CSSProperties = {
  margin: 0, padding: 0, listStyle: "none",
  display: "flex", flexDirection: "column", gap: 8,
};

const featureItemStyle: React.CSSProperties = {
  display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13, color: "#333",
};

const stepsListStyle: React.CSSProperties = {
  display: "flex", flexDirection: "column", gap: 10,
};

const primaryBtnStyle: React.CSSProperties = {
  padding: "8px 20px", background: "#0088cc", color: "#fff",
  border: "none", borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: "pointer",
};

const secondaryBtnStyle: React.CSSProperties = {
  padding: "8px 16px", background: "none", color: "#555",
  border: "1.5px solid #ddd", borderRadius: 7, fontSize: 13, cursor: "pointer",
};

const skipStyle: React.CSSProperties = {
  background: "none", border: "none", color: "#aaa", fontSize: 12, cursor: "pointer", padding: "4px 8px",
};
