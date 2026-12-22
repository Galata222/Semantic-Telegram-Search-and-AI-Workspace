/**
 * End-to-end-ish smoke for Phases A–C without a browser:
 * tokenize → index → search (L1 + CJK + sender) → highlight → RAG → import cancel.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { IndexerService, tokenize } from "../src/services/IndexerService.js";
import { SearchService } from "../src/services/SearchService.js";
import { RagService } from "../src/services/RagService.js";
import { ImportService } from "../src/services/ImportService.js";
import { highlightTerms } from "../src/services/highlight.js";
import type { IStorageService } from "../src/interfaces/StorageService.js";
import type { IEmbeddingQueue } from "../src/interfaces/EmbeddingQueue.js";
import type { Message } from "../src/models/Message.js";
import type { SummaryProvider } from "../src/services/SummaryService.js";

function createMemoryStore(): IStorageService & { _msgs: Map<string, Message> } {
  const msgs = new Map<string, Message>();
  return {
    _msgs: msgs,
    async putMessage(m) {
      msgs.set(m.id, m);
    },
    async getMessage(id) {
      return msgs.get(id);
    },
    async getMessagesByChatId(chatId) {
      return [...msgs.values()].filter((m) => m.chatId === chatId);
    },
    async getMessagesByWorkspaceId(workspaceId) {
      return [...msgs.values()].filter((m) => m.workspaceIds.includes(workspaceId));
    },
    async getAllMessages(query) {
      let all = [...msgs.values()].sort((a, b) => b.timestamp - a.timestamp);
      if (query?.dateFrom !== undefined) all = all.filter((m) => m.timestamp >= query.dateFrom!);
      if (query?.dateTo !== undefined) all = all.filter((m) => m.timestamp <= query.dateTo!);
      const offset = query?.offset ?? 0;
      const limit = query?.limit ?? 5000;
      return all.slice(offset, offset + limit);
    },
    async getChatIds() {
      return [...new Set([...msgs.values()].map((m) => m.chatId))];
    },
    async deleteMessage(id) {
      msgs.delete(id);
    },
    async hasMessage(id) {
      return msgs.has(id);
    },
    async updateMessageWorkspaces(messageId, workspaceIds) {
      const m = msgs.get(messageId);
      if (m) msgs.set(messageId, { ...m, workspaceIds });
    },
    async putFile() {},
    async getFile() {
      return undefined;
    },
    async getFilesByMessageId() {
      return [];
    },
    async archiveOldMessages() {
      return 0;
    },
    async getUsage() {
      return { hotBytes: 0, coldBytes: 0, messageCount: msgs.size, fileCount: 0 };
    },
    async clearAll() {
      msgs.clear();
    },
  };
}

describe("Phase A–C smoke", () => {
  let storage: ReturnType<typeof createMemoryStore>;
  let queue: IEmbeddingQueue;
  let indexer: IndexerService;
  let search: SearchService;

  beforeEach(() => {
    storage = createMemoryStore();
    queue = {
      enqueue: vi.fn().mockResolvedValue(undefined),
      flush: vi.fn().mockResolvedValue(undefined),
      getPendingCount: vi.fn().mockResolvedValue(0),
      pause: vi.fn(),
      resume: vi.fn(),
    };
    indexer = new IndexerService(storage, queue);
    search = new SearchService(storage);
  });

  it("indexes, searches Latin + CJK, filters sender, highlights, answers via RAG", async () => {
    await indexer.indexMessage({
      chatId: "c1",
      chatName: "Launch Team",
      senderName: "Alice",
      nativeId: "101",
      text: "The launch is Friday — ship the content summary",
      timestamp: 1_700_000_000_000,
      type: "text",
      attachments: [],
      links: [],
      workspaceIds: [],
    });
    await indexer.indexMessage({
      chatId: "c1",
      chatName: "Launch Team",
      senderName: "Bob",
      nativeId: "102",
      text: "开发内容总结已完成",
      timestamp: 1_700_000_100_000,
      type: "text",
      attachments: [],
      links: [],
      workspaceIds: [],
    });

    expect(storage._msgs.size).toBe(2);
    expect(queue.enqueue).toHaveBeenCalled();

    const latin = await search.search({ query: "launch Friday" });
    expect(latin.results.some((r) => r.message.nativeId === "101")).toBe(true);

    const cjk = await search.search({ query: "内容" });
    expect(cjk.results.some((r) => r.message.nativeId === "102")).toBe(true);

    const bySender = await search.search({
      query: "launch",
      filters: { senderNames: ["Alice"] },
    });
    expect(bySender.results).toHaveLength(1);
    expect(bySender.results[0]?.message.senderName).toBe("Alice");

    const snippet = latin.results[0]?.snippet ?? "";
    const marks = highlightTerms(snippet, tokenize("launch Friday"));
    expect(marks.some((p) => p.match)).toBe(true);

    const provider: SummaryProvider = {
      source: "local",
      summarize: vi.fn().mockResolvedValue({
        text: "Based on messages: Alice says launch is Friday.",
        actionItems: [],
      }),
    };
    const rag = new RagService(search, provider);
    const answer = await rag.answer("When is the launch?");
    expect(answer.sources.length).toBeGreaterThan(0);
    expect(answer.answer).toMatch(/Friday/i);
  });

  it("cancels a large import and keeps partial progress", async () => {
    const messages = Array.from({ length: 180 }, (_, i) => ({
      id: i + 1,
      type: "message",
      date: "2024-06-01T12:00:00",
      from: "User",
      text: `history line ${i} about project alpha`,
    }));

    let chunkPasses = 0;
    const importer = new ImportService(indexer);
    const progress = await importer.importExportFile(
      JSON.stringify({ name: "Archive", id: "archive-1", messages }),
      undefined,
      {
        shouldCancel: () => {
          chunkPasses += 1;
          return chunkPasses > 2; // allow two 50-msg chunks, then stop
        },
      },
    );

    expect(progress.cancelled).toBe(true);
    expect(progress.added).toBeGreaterThan(0);
    expect(progress.added).toBeLessThan(180);
    expect(storage._msgs.size).toBe(progress.added);

    const hit = await search.search({ query: "project alpha" });
    expect(hit.totalFound).toBeGreaterThan(0);
  });
});
