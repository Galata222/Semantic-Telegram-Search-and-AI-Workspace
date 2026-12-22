import { describe, it, expect, vi, beforeEach } from "vitest";
import { SearchService } from "../src/services/SearchService.js";
import { highlightTerms } from "../src/services/highlight.js";
import { tokenize } from "../src/services/IndexerService.js";
import { AI_LEVELS } from "@telegram-search/shared";
import type { IStorageService } from "../src/interfaces/StorageService.js";
import type { Message } from "../src/models/Message.js";

function msg(partial: Partial<Message> & Pick<Message, "id" | "text">): Message {
  return {
    chatId: "c1",
    chatName: "Chat",
    timestamp: 1_000,
    type: "text",
    attachments: [],
    links: [],
    workspaceIds: [],
    ...partial,
  };
}

const makeStorage = (messages: Message[]): IStorageService =>
  ({
    putMessage: vi.fn(),
    getMessage: vi.fn(),
    getMessagesByChatId: vi.fn().mockResolvedValue(messages),
    getMessagesByWorkspaceId: vi.fn().mockResolvedValue([]),
    getAllMessages: vi.fn().mockResolvedValue(messages),
    getChatIds: vi.fn().mockResolvedValue(["c1"]),
    deleteMessage: vi.fn(),
    hasMessage: vi.fn(),
    updateMessageWorkspaces: vi.fn(),
    putFile: vi.fn(),
    getFile: vi.fn(),
    getFilesByMessageId: vi.fn().mockResolvedValue([]),
    archiveOldMessages: vi.fn().mockResolvedValue(0),
    getUsage: vi.fn(),
    clearAll: vi.fn(),
  }) as unknown as IStorageService;

describe("SearchService L1", () => {
  let storage: IStorageService;
  let search: SearchService;

  beforeEach(() => {
    storage = makeStorage([
      msg({ id: "1", text: "The quick brown fox", tokens: ["quick", "brown", "fox"] }),
      msg({ id: "2", text: "开发内容总结报告", tokens: ["开", "发", "开发", "内", "容", "内容", "总", "结", "总结", "报", "告", "报告"] }),
      msg({
        id: "3",
        text: "hello from Alice",
        tokens: ["hello", "from", "alice"],
        senderName: "Alice",
      }),
      msg({
        id: "4",
        text: "Привет команда",
        tokens: ["привет", "команда"],
      }),
    ]);
    search = new SearchService(storage);
  });

  it("returns BM25 hits for Latin queries", async () => {
    const res = await search.search({ query: "brown fox" });
    expect(res.results.length).toBeGreaterThan(0);
    expect(res.results[0]?.message.id).toBe("1");
    expect(res.mode).toBe("lexical");
  });

  it("matches CJK substring tokens", async () => {
    const res = await search.search({ query: "内容" });
    expect(res.results.some((r) => r.message.id === "2")).toBe(true);
  });

  it("returns BM25 hits for Cyrillic queries", async () => {
    const res = await search.search({ query: "привет" });
    expect(res.results.some((r) => r.message.id === "4")).toBe(true);
  });

  it("matches Thai queries by character bigrams", async () => {
    const thai = "สวัสดีครับ";
    storage = makeStorage([
      msg({ id: "thai", text: thai, tokens: tokenize(thai) }),
      msg({ id: "other", text: "hello there", tokens: tokenize("hello there") }),
    ]);
    search = new SearchService(storage);
    const res = await search.search({ query: "สวัสดี" });
    expect(res.results.some((r) => r.message.id === "thai")).toBe(true);
  });

  it("filters by sender name", async () => {
    const res = await search.search({
      query: "hello",
      filters: { senderNames: ["Alice"] },
    });
    expect(res.results).toHaveLength(1);
    expect(res.results[0]?.message.senderName).toBe("Alice");
  });
});

describe("SearchService multilingual fallback", () => {
  it("uses embeddings at Level 2 when keyword search finds nothing", async () => {
    const storage = makeStorage([
      msg({
        id: "es",
        text: "la reunión es mañana",
        tokens: tokenize("la reunión es mañana"),
        embedding: [1, 0, 0],
      }),
      msg({
        id: "en",
        text: "unrelated lunch plans",
        tokens: tokenize("unrelated lunch plans"),
        embedding: [0, 1, 0],
      }),
    ]);
    const search = new SearchService(storage);
    const res = await search.search({
      query: "meeting tomorrow",
      aiLevel: AI_LEVELS.SEMANTIC_RERANK,
      queryVector: [0.9, 0.1, 0],
    });
    expect(res.results[0]?.message.id).toBe("es");
    expect(res.mode).toBe("full-semantic");
  });
});

describe("highlightTerms", () => {
  it("marks matching terms case-insensitively", () => {
    const parts = highlightTerms("Hello brown Fox", ["brown", "fox"]);
    const matched = parts.filter((p) => p.match).map((p) => p.text.toLowerCase());
    expect(matched).toContain("brown");
    expect(matched).toContain("fox");
  });
});
