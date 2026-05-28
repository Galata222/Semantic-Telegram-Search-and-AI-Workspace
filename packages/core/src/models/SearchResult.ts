import type { Message } from "./Message.js";

export type RetrievalMode = "lexical" | "semantic-rerank" | "full-semantic" | "archived";

export interface SearchResult {
  readonly message: Message;
  /** Combined relevance score (BM25 ± semantic delta) */
  readonly score: number;
  readonly mode: RetrievalMode;
  /** Snippet with matched terms highlighted */
  readonly snippet?: string;
}

export interface SearchResponse {
  readonly query: string;
  readonly results: SearchResult[];
  readonly totalFound: number;
  readonly durationMs: number;
  readonly mode: RetrievalMode;
}
