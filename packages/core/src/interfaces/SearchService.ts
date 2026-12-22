import type { SearchResponse } from "../models/SearchResult.js";
import type { AiLevel } from "@telegram-search/shared";

export interface SearchFilters {
  readonly chatIds?: string[];
  readonly workspaceIds?: string[];
  readonly dateFrom?: number;
  readonly dateTo?: number;
  readonly fileTypes?: string[];
  readonly messageTypes?: string[];
  /** Match against senderName (case-insensitive). */
  readonly senderNames?: string[];
}

export interface SearchOptions {
  readonly query: string;
  readonly filters?: SearchFilters;
  readonly limit?: number;
  readonly offset?: number;
  readonly aiLevel?: AiLevel;
  /** Pre-computed query embedding injected by the handler for Level 2+ reranking. */
  readonly queryVector?: number[];
}

export interface ISearchService {
  search(options: SearchOptions): Promise<SearchResponse>;

  /** Suggest completions as the user types */
  suggest(partialQuery: string, limit?: number): Promise<string[]>;
}
