interface Props {
  value: string;
  onChange: (query: string) => void;
}

export function SearchBar({ value, onChange }: Props): JSX.Element {
  return (
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder="Search messages, files, links…"
      autoFocus
      style={{
        width: "100%",
        padding: "8px 12px",
        fontSize: 14,
        border: "1px solid #ccc",
        borderRadius: 6,
        boxSizing: "border-box",
      }}
    />
  );
}
