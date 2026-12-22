import { parseTranscriptLine, type SummaryProvider, type SummarySource } from "@telegram-search/core";

const ACTION_RE =
  /\b(todo|to[- ]do|action item|will do|please|need to|must|should|can you|could you|don't forget|remember to|follow up|follow-up|asap|urgent)\b/i;

/**
 * Extractive summariser — runs entirely on-device, no external AI required.
 * Produces a paragraph summary + action-item list from raw message texts.
 * Suitable for Level 1 and Level 2 use; Level 3 will replace this with a
 * transformer-based provider (ONNX / WebGPU).
 */
export class LocalExtractiveProvider implements SummaryProvider {
  readonly source: SummarySource = "local";

  summarize(
    messages: string[],
    hint?: string,
  ): Promise<{ text: string; actionItems: string[] }> {
    if (messages.length === 0) {
      return Promise.resolve({ text: "No messages to summarize.", actionItems: [] });
    }

    // SummaryService uses "[Sender]: body"; RagService uses "[1] (Chat · Sender): body"
    const parsed = messages.map((raw) => parseTranscriptLine(raw));

    // ── Participants ──────────────────────────────────────────────────────────
    const senderCounts = new Map<string, number>();
    for (const { sender } of parsed) {
      senderCounts.set(sender, (senderCounts.get(sender) ?? 0) + 1);
    }
    const topSenders = [...senderCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([name]) => name);

    const participantStr =
      topSenders.length <= 3
        ? topSenders.join(", ")
        : `${topSenders.slice(0, 3).join(", ")} and ${senderCounts.size - 3} others`;

    // ── Key sentences (longest non-trivial bodies, deduplicated) ─────────────
    const seen = new Set<string>();
    const keySentences = parsed
      .map(({ body }) => body)
      .filter((b) => b.length > 40)
      .sort((a, b) => b.length - a.length) // prefer more substantial messages
      .filter((b) => {
        const key = b.slice(0, 60).toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 4)
      .map((b) => (b.length > 120 ? `${b.slice(0, 120)}…` : b));

    // ── Action items ──────────────────────────────────────────────────────────
    const actionItems = parsed
      .filter(({ body }) => ACTION_RE.test(body))
      .map(({ sender, body }) => {
        const clean = body.length > 100 ? `${body.slice(0, 100)}…` : body;
        return `${sender}: ${clean}`;
      })
      .slice(0, 8);

    // ── Q&A path (RAG) — when the hint carries an explicit Question: ─────────
    const questionMatch = hint?.match(/Question:\s*([\s\S]+)$/i);
    if (questionMatch?.[1]) {
      const qTokens = questionMatch[1]
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, " ")
        .split(/\s+/)
        .filter((t) => t.length > 2);
      const ranked = parsed
        .map(({ sender, body }) => {
          const lower = body.toLowerCase();
          const hits = qTokens.reduce((n, t) => n + (lower.includes(t) ? 1 : 0), 0);
          return { sender, body, hits };
        })
        .filter((r) => r.hits > 0)
        .sort((a, b) => b.hits - a.hits || b.body.length - a.body.length)
        .slice(0, 3);

      if (ranked.length === 0) {
        return Promise.resolve({
          text: "The retrieved messages do not clearly answer that question based on keyword overlap. Try enabling cloud AI or refining the question.",
          actionItems,
        });
      }

      const answer = ranked
        .map((r) => {
          const clean = r.body.length > 160 ? `${r.body.slice(0, 160)}…` : r.body;
          return `${r.sender}: ${clean}`;
        })
        .join(" ");

      return Promise.resolve({
        text: `Based on ${ranked.length} matching message${ranked.length === 1 ? "" : "s"}: ${answer}`,
        actionItems,
      });
    }

    // ── Compose summary ───────────────────────────────────────────────────────
    const lines: string[] = [
      `${messages.length} message${messages.length === 1 ? "" : "s"} from ${participantStr}.`,
    ];

    if (hint) lines.push(`Focus: ${hint}.`);

    if (keySentences.length > 0) {
      lines.push(`Key highlights: ${keySentences.join(" · ")}`);
    }

    return Promise.resolve({ text: lines.join(" "), actionItems });
  }
}
