/**
 * Parse a transcript line produced by SummaryService or RagService.
 *
 * SummaryService: `[Sender]: body`
 * RagService:     `[1] (Chat · Sender): body`
 */
export function parseTranscriptLine(raw: string): { sender: string; body: string } {
  const rag = raw.match(/^\[\d+\]\s*\((.+)\):\s*([\s\S]*)$/);
  if (rag) {
    const inner = rag[1] ?? "";
    const sep = inner.lastIndexOf(" · ");
    const sender = (sep >= 0 ? inner.slice(sep + 3) : inner).trim() || "Unknown";
    return { sender, body: (rag[2] ?? "").trim() };
  }

  const summary = raw.match(/^\[(.+?)\]:\s*([\s\S]*)$/);
  if (summary) {
    return {
      sender: (summary[1] ?? "Unknown").trim() || "Unknown",
      body: (summary[2] ?? "").trim(),
    };
  }

  return { sender: "Unknown", body: raw.trim() };
}
