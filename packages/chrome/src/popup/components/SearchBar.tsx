interface Props {
  value: string;
  onChange: (query: string) => void;
}

export function SearchBar({ value, onChange }: Props): JSX.Element {
  return (
    <div style={{ position: "relative" }}>
      <svg
        width="16" height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#9AA1A9"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{
          position: "absolute",
          left: 11,
          top: "50%",
          transform: "translateY(-50%)",
          pointerEvents: "none",
          flexShrink: 0,
        }}
      >
        <circle cx="11" cy="11" r="8" />
        <line x1="21" y1="21" x2="16.65" y2="16.65" />
      </svg>
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Search messages, files, links…"
        aria-label="Search messages, files, and links"
        autoFocus
        style={{
          width: "100%",
          padding: "10px 12px 10px 36px",
          fontSize: 15,
          border: "none",
          borderRadius: 22,
          background: "#F1F3F5",
          boxSizing: "border-box",
          outline: "none",
          color: "#222",
          caretColor: "#2AABEE",
        }}
      />
    </div>
  );
}
