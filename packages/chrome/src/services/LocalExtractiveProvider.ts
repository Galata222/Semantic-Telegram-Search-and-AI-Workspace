import type { SummaryProvider, SummarySource } from "@telegram-search/core";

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

    // Parse "[Sender]: body" format produced by SummaryService
    const parsed = messages.map((raw) => {
      const m = raw.match(/^\[(.+?)\]:\s*([\s\S]*)/);
      return { sender: m?.[1] ?? "Unknown", body: (m?.[2] ?? raw).trim() };
    });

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
