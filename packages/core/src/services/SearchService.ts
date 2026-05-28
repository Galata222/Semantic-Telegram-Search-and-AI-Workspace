import type { ISearchService, SearchOptions } from "../interfaces/SearchService.js";
import type { IStorageService } from "../interfaces/StorageService.js";
import type { SearchResponse, SearchResult } from "../models/SearchResult.js";
import type { Message } from "../models/Message.js";
import { tokenize } from "./IndexerService.js";

const K1 = 1.5;
const B = 0.75;
const DEFAULT_LIMIT = 20;
const SCAN_LIMIT = 10_000;

/**
 * BM25 full-text retrieval over the hot message store.
 * Operates entirely in-process — no external index required.
 * Level 2 semantic reranking is a drop-in replacement injected at Phase 2.
 */
export class SearchService implements ISearchService {
  constructor(private readonly storage: IStorageService) {}

  async search(options: SearchOptions): Promise<SearchResponse> {
    const start = Date.now();
    const queryTokens = tokenize(options.query);

    if (queryTokens.length === 0) {
      return this.empty(options.query, start);
    }

    const candidates = await this.getCandidates(options);
    if (candidates.length === 0) {
      return this.empty(options.query, start);
    }

    const docs = candidates.map((msg) => ({
      msg,
      tokens: msg.tokens?.length ? msg.tokens : tokenize(msg.text),
    }));

    const N = docs.length;
    const avgdl = docs.reduce((s, d) => s + d.tokens.length, 0) / N || 1;

    // Compute document frequencies once per query
    const df = new Map<string, number>();
    for (const { tokens } of docs) {
      for (const term of new Set(tokens)) {
        df.set(term, (df.get(term) ?? 0) + 1);
      }
    }

    const scored = docs
      .map(({ msg, tokens }) => {
        const len = tokens.length || 1;
        let score = 0;

        for (const term of queryTokens) {
          const tf = countOccurrences(tokens, term);
          if (tf === 0) continue;

          const docFreq = df.get(term) ?? 0;
          const idf = Math.log((N - docFreq + 0.5) / (docFreq + 0.5) + 1);
          const normTf = (tf * (K1 + 1)) / (tf + K1 * (1 - B + B * (len / avgdl)));
          score += idf * normTf;
        }

        return { msg, score };
      })
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score);

    const limit = options.limit ?? DEFAULT_LIMIT;
    const offset = options.offset ?? 0;
    const page = scored.slice(offset, offset + limit);

    const results: SearchResult[] = page.map(({ msg, score }) => ({
      message: msg,
      score,
      mode: "lexical",
      snippet: buildSnippet(msg.text, queryTokens),
    }));

    return {
      query: options.query,
      results,
      totalFound: scored.length,
      durationMs: Date.now() - start,
      mode: "lexical",
    };
  }

  async suggest(partialQuery: string, _limit = 5): Promise<string[]> {
    if (partialQuery.length < 2) return [];
    const lc = partialQuery.toLowerCase();
    const messages = await this.storage.getAllMessages({ limit: 500 });
    const seen = new Set<string>();
    const suggestions: string[] = [];

    for (const msg of messages) {
      for (const token of msg.tokens ?? tokenize(msg.text)) {
        if (token.startsWith(lc) && !seen.has(token)) {
          seen.add(token);
          suggestions.push(token);
          if (suggestions.length >= _limit) return suggestions;
        }
      }
    }
    return suggestions;
  }

  private async getCandidates(options: SearchOptions): Promise<Message[]> {
    const f = options.filters;

    let msgs: Message[];

    if (f?.chatIds && f.chatIds.length > 0) {
      const groups = await Promise.all(
        f.chatIds.map((cid) => this.storage.getMessagesByChatId(cid))
      );
      msgs = applyDateFilter(groups.flat(), f.dateFrom, f.dateTo);
    } else {
      msgs = await this.storage.getAllMessages({
        limit: SCAN_LIMIT,
        ...(f?.dateFrom !== undefined && { dateFrom: f.dateFrom }),
        ...(f?.dateTo !== undefined && { dateTo: f.dateTo }),
      });
    }

    if (f?.workspaceIds && f.workspaceIds.length > 0) {
      const ws = new Set(f.workspaceIds);
      msgs = msgs.filter((m) => m.workspaceIds.some((id) => ws.has(id)));
    }

    if (f?.messageTypes && f.messageTypes.length > 0) {
      const types = new Set(f.messageTypes);
      msgs = msgs.filter((m) => types.has(m.type));
    }

    return msgs;
  }

  private empty(query: string, start: number): SearchResponse {
    return { query, results: [], totalFound: 0, durationMs: Date.now() - start, mode: "lexical" };
  }
}

function countOccurrences(tokens: string[], term: string): number {
  let count = 0;
  for (const t of tokens) if (t === term) count++;
  return count;
}

function applyDateFilter(msgs: Message[], from?: number, to?: number): Message[] {
  return msgs.filter(
    (m) => (from === undefined || m.timestamp >= from) && (to === undefined || m.timestamp <= to)
  );
}

function buildSnippet(text: string, terms: string[]): string {
  const lower = text.toLowerCase();
  const firstHit = terms
    .map((t) => lower.indexOf(t))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b)[0];

  const start = firstHit !== undefined ? Math.max(0, firstHit - 40) : 0;
  const raw = text.slice(start, start + 200);
  return start > 0 ? `…${raw}` : raw;
}
