import type { SummaryProvider, SummarySource } from "@telegram-search/core";
import { createLogger } from "@telegram-search/shared";

const log = createLogger("gemini-summary");

const MODEL = "gemini-3.8-flash";
const API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
const MAX_OUTPUT_TOKENS = 1024;
const MAX_INPUT_CHARS = 12_000;

const SUMMARY_PROMPT = [
  "You summarize Telegram conversation transcripts for a personal AI knowledge workspace.",
  'Respond with ONLY a JSON object of the exact shape {"summary": string, "action_items": string[]}.',
  "The summary should be 2-4 sentences capturing the key topics, decisions, and outcomes.",
  "action_items should list concrete follow-ups, decisions, or tasks explicitly mentioned; use an empty array if there are none.",
  "Do not include any text outside the JSON object.",
].join(" ");

const ASK_PROMPT = [
  "You answer questions about a personal Telegram message index.",
  "Use only the numbered excerpts in the user message. If they are insufficient, say what is missing.",
  'Respond with ONLY a JSON object of the exact shape {"summary": string, "action_items": string[]}.',
  "Put the answer in summary. Put explicit follow-ups from the excerpts in action_items, or use an empty array.",
  "Do not include any text outside the JSON object.",
].join(" ");

interface GeminiPart {
  text?: string;
  thought?: boolean;
}

interface GeminiResponse {
  candidates?: { content?: { parts?: GeminiPart[] } }[];
  promptFeedback?: { blockReason?: string };
  error?: { message?: string };
}

/**
 * Generative summaries and Ask answers via the Gemini API.
 * Only invoked when the user has opted into cloud features, selected Gemini,
 * and supplied their own API key. The key stays in local storage and is sent
 * only to generativelanguage.googleapis.com.
 */
export class GeminiSummaryProvider implements SummaryProvider {
  readonly source: SummarySource = "cloud";

  constructor(private readonly apiKey: string) {}

  async summarize(
    messages: string[],
    hint?: string,
  ): Promise<{ text: string; actionItems: string[] }> {
    if (messages.length === 0) {
      return { text: "No messages to summarize.", actionItems: [] };
    }

    const asking = Boolean(hint && /Question:/i.test(hint));
    const transcript = truncateFromStart(messages.join("\n"), MAX_INPUT_CHARS);
    const userContent = hint
      ? `Focus: ${hint}\n\nTranscript:\n${transcript}`
      : `Transcript:\n${transcript}`;

    const res = await fetch(API_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": this.apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: asking ? ASK_PROMPT : SUMMARY_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: userContent }] }],
        generationConfig: {
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          responseMimeType: "application/json",
          temperature: 0.2,
        },
      }),
    });

    const body = await res.text().catch(() => "");
    if (!res.ok) {
      throw new Error(`Gemini request failed (${res.status}): ${body.slice(0, 200)}`);
    }

    let data: GeminiResponse;
    try {
      data = JSON.parse(body) as GeminiResponse;
    } catch {
      throw new Error("Gemini returned a response that was not JSON");
    }

    if (data.promptFeedback?.blockReason) {
      throw new Error(`Gemini blocked the request (${data.promptFeedback.blockReason})`);
    }

    const raw = (data.candidates?.[0]?.content?.parts ?? [])
      .filter((part) => !part.thought && part.text)
      .map((part) => part.text)
      .join("");

    if (!raw.trim()) {
      throw new Error(data.error?.message || "Gemini returned an empty response");
    }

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
    log.warn("Failed to parse Gemini summary JSON, using raw text:", err);
    return { text: raw.trim() || "Summary unavailable.", actionItems: [] };
  }
}
