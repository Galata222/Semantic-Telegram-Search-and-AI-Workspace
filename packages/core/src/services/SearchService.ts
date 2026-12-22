import type { ISearchService, SearchOptions } from "../interfaces/SearchService.js";
import type { IStorageService } from "../interfaces/StorageService.js";
import type { SearchResponse, SearchResult, RetrievalMode } from "../models/SearchResult.js";
import type { Message } from "../models/Message.js";
import { categorizeFile } from "../models/IndexedFile.js";
import { tokenize } from "./IndexerService.js";
import { cosineSimilarity } from "./similarity.js";
import { AI_LEVELS } from "@telegram-search/shared";

const K1 = 1.5;
const B = 0.75;
const DEFAULT_LIMIT = 20;
const SCAN_LIMIT = 10_000;
// BM25 retrieves this many candidates before reranking at Level 2
const RERANK_POOL = 150;
// Level 3 does a full exhaustive cosine scan — raise the ceiling
const FULL_SEMANTIC_SCAN_LIMIT = 100_000;

export class SearchService implements ISearchService {
  constructor(private readonly storage: IStorageService) {}

  async search(options: SearchOptions): Promise<SearchResponse> {
    const start = Date.now();
    const queryTokens = tokenize(options.query);
    const aiLevel = options.aiLevel ?? AI_LEVELS.LEXICAL;

    // ── Level 3: pure semantic — skip BM25, full cosine scan ─────────────────
    if (aiLevel >= AI_LEVELS.FULL_SEMANTIC && options.queryVector?.length) {
      if (!options.query.trim()) return this.empty(options.query, start, "full-semantic");
      return this.fullSemantic(options, queryTokens, start);
    }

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

    // ── Level 2: semantic reranking ───────────────────────────────────────────
    if (aiLevel >= AI_LEVELS.SEMANTIC_RERANK && options.queryVector?.length) {
      // Keyword search can miss a paraphrase or a query in another language.
      // When BM25 finds nothing, fall back to the embedding scan.
      if (scored.length === 0) {
        return this.fullSemantic(options, queryTokens, start);
      }
      return this.rerank(scored, options.queryVector, options, queryTokens, start);
    }

    // ── Level 1: BM25 only ────────────────────────────────────────────────────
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

  private rerank(
    scored: { msg: Message; score: number }[],
    queryVector: number[],
    options: SearchOptions,
    queryTokens: string[],
    start: number,
  ): SearchResponse {
    // Use a wider pool for reranking so BM25 doesn't prune good semantic matches
    const pool = scored.slice(0, RERANK_POOL);
    const maxBm25 = pool[0]?.score ?? 1;

    const reranked = pool
      .map(({ msg, score }) => {
        const bm25Norm = maxBm25 > 0 ? score / maxBm25 : 0;
        const semantic = msg.embedding ? cosineSimilarity(queryVector, msg.embedding) : null;
        // When embedding is available: 70 % semantic + 30 % BM25
        // When not yet embedded: fall back to BM25 score only
        const finalScore = semantic !== null
          ? 0.3 * bm25Norm + 0.7 * semantic
          : bm25Norm;
        return { msg, score: finalScore, hasEmbedding: semantic !== null };
      })
      .sort((a, b) => b.score - a.score);

    const limit = options.limit ?? DEFAULT_LIMIT;
    const offset = options.offset ?? 0;
    const page = reranked.slice(offset, offset + limit);

    const results: SearchResult[] = page.map(({ msg, score }) => ({
      message: msg,
      score,
      mode: "semantic-rerank",
      snippet: buildSnippet(msg.text, queryTokens),
    }));

    return {
      query: options.query,
      results,
      totalFound: reranked.length,
      durationMs: Date.now() - start,
      mode: "semantic-rerank",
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

  private async fullSemantic(
    options: SearchOptions,
    queryTokens: string[],
    start: number,
  ): Promise<SearchResponse> {
    const queryVector = options.queryVector!;
    const candidates = await this.getCandidates(options, FULL_SEMANTIC_SCAN_LIMIT);

    // Keep only messages that have been embedded
    const embedded = candidates.filter(
      (msg): msg is Message & { embedding: number[] } =>
        Array.isArray(msg.embedding) && msg.embedding.length > 0,
    );

    if (embedded.length === 0) {
      return this.empty(options.query, start, "full-semantic");
    }

    const scored = embedded
      .map((msg) => ({ msg, score: cosineSimilarity(queryVector, msg.embedding) }))
      .sort((a, b) => b.score - a.score);

    const limit = options.limit ?? DEFAULT_LIMIT;
    const offset = options.offset ?? 0;
    const page = scored.slice(offset, offset + limit);

    const results: SearchResult[] = page.map(({ msg, score }) => ({
      message: msg,
      score,
      mode: "full-semantic",
      snippet: buildSnippet(msg.text, queryTokens),
    }));

    return {
      query: options.query,
      results,
      totalFound: scored.length,
      durationMs: Date.now() - start,
      mode: "full-semantic",
    };
  }

  private async getCandidates(options: SearchOptions, scanLimit = SCAN_LIMIT): Promise<Message[]> {
    const f = options.filters;
    let msgs: Message[];

    if (f?.chatIds && f.chatIds.length > 0) {
      const groups = await Promise.all(
        f.chatIds.map((cid) => this.storage.getMessagesByChatId(cid))
      );
      msgs = applyDateFilter(groups.flat(), f.dateFrom, f.dateTo);
    } else {
      msgs = await this.storage.getAllMessages({
        limit: scanLimit,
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

    if (f?.fileTypes && f.fileTypes.length > 0) {
      const types = new Set(f.fileTypes);
      msgs = msgs.filter((m) => messageHasFileType(m, types));
    }

    if (f?.senderNames && f.senderNames.length > 0) {
      const senders = new Set(f.senderNames.map((s) => s.toLowerCase()));
      msgs = msgs.filter(
        (m) => m.senderName !== undefined && senders.has(m.senderName.toLowerCase()),
      );
    }

    return msgs;
  }

  private empty(query: string, start: number, mode: RetrievalMode = "lexical"): SearchResponse {
    return { query, results: [], totalFound: 0, durationMs: Date.now() - start, mode };
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function countOccurrences(tokens: string[], term: string): number {
  let count = 0;
  for (const t of tokens) if (t === term) count++;
  return count;
}

/** True if the message carries a file/link matching any of the requested categories. */
function messageHasFileType(msg: Message, types: Set<string>): boolean {
  if (types.has("link") && msg.links.length > 0) return true;
  return msg.attachments.some((att) => types.has(categorizeFile(att.mimeType, att.name)));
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
