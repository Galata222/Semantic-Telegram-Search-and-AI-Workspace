import { describe, it, expect, vi, beforeEach } from "vitest";
import { IndexerService, tokenize } from "../src/services/IndexerService.js";
import type { IStorageService } from "../src/interfaces/StorageService.js";
import type { IEmbeddingQueue } from "../src/interfaces/EmbeddingQueue.js";

const makeStorage = (): IStorageService =>
  ({
    putMessage: vi.fn().mockResolvedValue(undefined),
    getMessage: vi.fn().mockResolvedValue(undefined),
    getMessagesByChatId: vi.fn().mockResolvedValue([]),
    getMessagesByWorkspaceId: vi.fn().mockResolvedValue([]),
    getAllMessages: vi.fn().mockResolvedValue([]),
    getChatIds: vi.fn().mockResolvedValue([]),
    deleteMessage: vi.fn().mockResolvedValue(undefined),
    hasMessage: vi.fn().mockResolvedValue(false),
    updateMessageWorkspaces: vi.fn().mockResolvedValue(undefined),
    putFile: vi.fn().mockResolvedValue(undefined),
    getFile: vi.fn().mockResolvedValue(undefined),
    getFilesByMessageId: vi.fn().mockResolvedValue([]),
    archiveOldMessages: vi.fn().mockResolvedValue(0),
    getUsage: vi.fn().mockResolvedValue({ hotBytes: 0, coldBytes: 0, messageCount: 0, fileCount: 0 }),
    clearAll: vi.fn().mockResolvedValue(undefined),
  }) as unknown as IStorageService;

const makeQueue = (): IEmbeddingQueue => ({
  enqueue: vi.fn().mockResolvedValue(undefined),
  flush: vi.fn().mockResolvedValue(undefined),
  getPendingCount: vi.fn().mockResolvedValue(0),
  pause: vi.fn(),
  resume: vi.fn(),
});

describe("tokenize", () => {
  it("lowercases and splits on whitespace", () => {
    expect(tokenize("Hello World")).toEqual(["hello", "world"]);
  });

  it("strips punctuation", () => {
    expect(tokenize("foo, bar!")).toEqual(["foo", "bar"]);
  });

  it("removes stop words", () => {
    const tokens = tokenize("the quick brown fox");
    expect(tokens).not.toContain("the");
    expect(tokens).toContain("quick");
  });

  it("drops single-character latin tokens", () => {
    expect(tokenize("a b c dog")).not.toContain("a");
  });

  it("keeps accented and non-Latin words", () => {
    expect(tokenize("Café naïve")).toEqual(["café", "naïve"]);
    expect(tokenize("Привет мир")).toEqual(["привет", "мир"]);
    expect(tokenize("مرحبا بالعالم")).toEqual(["مرحبا", "بالعالم"]);
  });

  it("normalizes compatibility characters and Arabic spelling variants", () => {
    expect(tokenize("Ｈｅｌｌｏ")).toEqual(["hello"]);
    expect(tokenize("أحمد")).toEqual(tokenize("احمد"));
    expect(tokenize("مدرسة")).toEqual(tokenize("مدرسه"));
  });

  it("keeps words that use combining marks", () => {
    expect(tokenize("नमस्ते दुनिया")).toEqual(["नमस्ते", "दुनिया"]);
  });

  it("emits CJK unigrams and bigrams", () => {
    const tokens = tokenize("内容总结");
    expect(tokens).toContain("内");
    expect(tokens).toContain("容");
    expect(tokens).toContain("内容");
    expect(tokens).toContain("总结");
  });

  it("emits Thai unigrams and bigrams", () => {
    const tokens = tokenize("สวัสดี");
    expect(tokens).toContain("ส");
    expect(tokens).toContain("สว");
    expect(tokens).toContain("ดี");
  });
});

describe("IndexerService", () => {
  let storage: IStorageService;
  let queue: IEmbeddingQueue;
  let indexer: IndexerService;

  const baseMsg = {
    chatId: "c1",
    chatName: "Test Chat",
    text: "Hello world this is a test message",
    timestamp: 1_000_000,
    type: "text" as const,
    attachments: [],
    links: [],
    workspaceIds: [],
  };

  beforeEach(() => {
    storage = makeStorage();
    queue = makeQueue();
    indexer = new IndexerService(storage, queue);
  });

  it("indexes a new message, stores tokens, enqueues for embedding", async () => {
    const added = await indexer.indexMessage(baseMsg);

    expect(added).toBe(true);
    expect(storage.putMessage).toHaveBeenCalledOnce();

    const stored = vi.mocked(storage.putMessage).mock.calls[0]?.[0];
    expect(stored).toBeDefined();
    expect(stored!.tokens).toBeInstanceOf(Array);
    expect(stored!.tokens!.length).toBeGreaterThan(0);

    expect(queue.enqueue).toHaveBeenCalledOnce();
  });

  it("skips duplicate messages (hasMessage returns true)", async () => {
    vi.mocked(storage.hasMessage).mockResolvedValue(true);
    const added = await indexer.indexMessage(baseMsg);
    expect(added).toBe(false);
    expect(storage.putMessage).not.toHaveBeenCalled();
  });

  it("returns correct batch counts", async () => {
    vi.mocked(storage.hasMessage)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);

    const result = await indexer.indexBatch([
      { ...baseMsg, timestamp: 1 },
      { ...baseMsg, timestamp: 2 },
      { ...baseMsg, timestamp: 3 },
    ]);

    expect(result.added).toBe(2);
    expect(result.skipped).toBe(1);
  });

  it("getStats aggregates message count and chat count", async () => {
    vi.mocked(storage.getUsage).mockResolvedValue({
      hotBytes: 0, coldBytes: 0, messageCount: 42, fileCount: 3,
    });
    vi.mocked(storage.getChatIds).mockResolvedValue(["c1", "c2", "c3"]);

    const stats = await indexer.getStats();
    expect(stats.totalMessages).toBe(42);
    expect(stats.totalChats).toBe(3);
  });
});
