import type { SummaryProvider, SummarySource } from "@telegram-search/core";
import { createLogger } from "@telegram-search/shared";

const log = createLogger("claude-summary");

const API_URL = "https://api.anthropic.com/v1/messages";
const MODEL = "claude-sonnet-5";
const ANTHROPIC_VERSION = "2023-06-01";
const MAX_TOKENS = 1024;
const MAX_INPUT_CHARS = 12_000;

const SYSTEM_PROMPT = [
  "You summarize Telegram conversation transcripts for a personal AI knowledge workspace.",
  'Respond with ONLY a JSON object of the exact shape {"summary": string, "action_items": string[]}.',
  "The summary should be 2-4 sentences capturing the key topics, decisions, and outcomes.",
  "action_items should list concrete follow-ups, decisions, or tasks explicitly mentioned; use an empty array if there are none.",
  "Do not include any text outside the JSON object.",
].join(" ");

/**
 * Real generative summarization via the Anthropic Messages API.
 * Only invoked when the user has opted into cloud features and supplied
 * their own API key (see settings-store.ts) — message text otherwise never
 * leaves the device.
 */
export class ClaudeSummaryProvider implements SummaryProvider {
  readonly source: SummarySource = "cloud";

  constructor(private readonly apiKey: string) {}

  async summarize(
    messages: string[],
    hint?: string,
  ): Promise<{ text: string; actionItems: string[] }> {
    if (messages.length === 0) {
      return { text: "No messages to summarize.", actionItems: [] };
    }

    const transcript = truncateFromStart(messages.join("\n"), MAX_INPUT_CHARS);
    const userContent = hint
      ? `Focus: ${hint}\n\nTranscript:\n${transcript}`
      : `Transcript:\n${transcript}`;

    const res = await fetch(API_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
        // Required for calls made directly from a browser/extension context
        // rather than through a backend proxy.
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: MAX_TOKENS,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: userContent }],
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`Claude summarization failed (${res.status}): ${body.slice(0, 200)}`);
    }

    const data = (await res.json()) as { content?: { type: string; text?: string }[] };
    const raw = data.content?.find((block) => block.type === "text")?.text ?? "";
    return parseSummary(raw);
  }
}

function truncateFromStart(text: string, max: number): string {
  if (text.length <= max) return text;
  return `…${text.slice(text.length - max)}`;
}

function parseSummary(raw: string): { text: string; actionItems: string[] } {
  try {
    const match = raw.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(match ? match[0] : raw) as {
      summary?: string;
      action_items?: string[];
    };
    return {
      text: parsed.summary?.trim() || raw.trim() || "Summary unavailable.",
      actionItems: Array.isArray(parsed.action_items)
        ? parsed.action_items.filter((item): item is string => typeof item === "string")
        : [],
    };
  } catch (err) {
    log.warn("Failed to parse Claude summary JSON, using raw text:", err);
    return { text: raw.trim() || "Summary unavailable.", actionItems: [] };
  }
}
