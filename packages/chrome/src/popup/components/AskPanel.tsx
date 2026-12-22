import { useState } from "react";
import { useRag } from "../hooks/useRag.js";

export function AskPanel(): JSX.Element {
  const [question, setQuestion] = useState("");
  const { state, answer, error, ask, reset } = useRag();
  const asking = state === "asking";

  return (
    <div style={{
      marginTop: 8,
      padding: "8px 10px",
      border: "1px solid #E8ECF0",
      borderRadius: 8,
      background: "#FAFBFC",
    }}>
      <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#9AA1A9", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>
        Ask your messages
      </label>
      <div style={{ display: "flex", gap: 6 }}>
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !asking) ask(question);
          }}
          placeholder="e.g. What did we decide about the launch date?"
          aria-label="Ask a question about indexed messages"
          disabled={asking}
          style={{
            flex: 1,
            fontSize: 13,
            padding: "7px 10px",
            border: "1px solid #DDE1E7",
            borderRadius: 7,
            outline: "none",
            color: "#222",
            background: "#fff",
          }}
        />
        <button
          type="button"
          onClick={() => ask(question)}
          disabled={asking || !question.trim()}
          style={{
            border: "none",
            borderRadius: 7,
            background: asking || !question.trim() ? "#B0D9F0" : "#2AABEE",
            color: "#fff",
            fontSize: 12,
            fontWeight: 600,
            padding: "7px 12px",
            cursor: asking || !question.trim() ? "default" : "pointer",
          }}
        >
          {asking ? "…" : "Ask"}
        </button>
      </div>

      {error && (
        <p style={{ margin: "8px 0 0", fontSize: 12, color: "#C62828" }}>{error}</p>
      )}

      {answer && (
        <div style={{ marginTop: 10 }}>
          <p style={{ margin: 0, fontSize: 13, color: "#222", lineHeight: 1.45, whiteSpace: "pre-wrap" }}>
            {answer.answer}
          </p>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
            <span style={{ fontSize: 11, color: "#9AA1A9" }}>
              {answer.sources.length} source{answer.sources.length === 1 ? "" : "s"}
              {" · "}
              {answer.providerSource}
              {" · "}
              {answer.durationMs}ms
            </span>
            <button
              type="button"
              onClick={reset}
              style={{ background: "none", border: "none", color: "#2AABEE", fontSize: 11, cursor: "pointer", textDecoration: "underline", padding: 0 }}
            >
              Clear
            </button>
          </div>
          {answer.sources.length > 0 && (
            <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
              {answer.sources.slice(0, 5).map((s) => (
                <li
                  key={s.messageId}
                  style={{
                    fontSize: 11,
                    color: "#555",
                    background: "#fff",
                    border: "1px solid #EEF1F4",
                    borderRadius: 6,
                    padding: "5px 8px",
                  }}
                >
                  <strong style={{ color: "#2AABEE" }}>{s.chatName}</strong>
                  {" — "}
                  {s.snippet.slice(0, 120)}
                  {s.snippet.length > 120 ? "…" : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
