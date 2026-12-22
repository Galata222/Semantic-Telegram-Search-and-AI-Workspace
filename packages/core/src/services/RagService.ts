import type { ISearchService, SearchOptions } from "../interfaces/SearchService.js";
import type { SummaryProvider, SummarySource } from "./SummaryService.js";
import type { SearchResult } from "../models/SearchResult.js";

export interface RagSource {
  readonly messageId: string;
  readonly chatId: string;
  readonly chatName: string;
  readonly snippet: string;
  readonly score: number;
}

export interface RagAnswer {
  readonly question: string;
  readonly answer: string;
  readonly sources: RagSource[];
  readonly providerSource: SummarySource;
  readonly durationMs: number;
}

const DEFAULT_TOP_K = 8;

/**
 * Retrieval-augmented Q&A over the local index:
 * search top-k → pass snippets to a SummaryProvider (local extractive or BYOK cloud).
 */
export class RagService {
  constructor(
    private readonly search: ISearchService,
    private readonly provider: SummaryProvider,
  ) {}

  async answer(question: string, options?: Omit<SearchOptions, "query">): Promise<RagAnswer> {
    const start = Date.now();
    const trimmed = question.trim();
    if (!trimmed) {
      return {
        question,
        answer: "Ask a question about your indexed Telegram messages.",
        sources: [],
        providerSource: this.provider.source,
        durationMs: Date.now() - start,
      };
    }

    const topK = options?.limit ?? DEFAULT_TOP_K;
    const response = await this.search.search({
      ...options,
      query: trimmed,
      limit: topK,
    });

    if (response.results.length === 0) {
      return {
        question: trimmed,
        answer: "No relevant messages found in your local index. Index more chats or try a different question.",
        sources: [],
        providerSource: this.provider.source,
        durationMs: Date.now() - start,
      };
    }

    const contextLines = response.results.map((r, i) => formatContextLine(r, i + 1));
    const hint =
      `Answer the user's question using ONLY the numbered message excerpts below. ` +
      `If the excerpts are insufficient, say what is missing. Be concise. ` +
      `Question: ${trimmed}`;

    const { text } = await this.provider.summarize(contextLines, hint);

    return {
      question: trimmed,
      answer: text,
      sources: response.results.map((r) => ({
        messageId: r.message.id,
        chatId: r.message.chatId,
        chatName: r.message.chatName,
        snippet: r.snippet ?? r.message.text.slice(0, 160),
        score: r.score,
      })),
      providerSource: this.provider.source,
      durationMs: Date.now() - start,
    };
  }
}

function formatContextLine(r: SearchResult, index: number): string {
  const who = r.message.senderName ?? "?";
  const chat = r.message.chatName || r.message.chatId;
  const body = r.message.text.slice(0, 400);
  return `[${index}] (${chat} · ${who}): ${body}`;
}
