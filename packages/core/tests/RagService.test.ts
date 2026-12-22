import { describe, it, expect, vi } from "vitest";
import { RagService } from "../src/services/RagService.js";
import type { ISearchService } from "../src/interfaces/SearchService.js";
import type { SummaryProvider } from "../src/services/SummaryService.js";
import type { Message } from "../src/models/Message.js";

describe("RagService", () => {
  it("returns a no-results answer when search is empty", async () => {
    const search: ISearchService = {
      search: vi.fn().mockResolvedValue({
        query: "x",
        results: [],
        totalFound: 0,
        durationMs: 1,
        mode: "lexical",
      }),
      suggest: vi.fn().mockResolvedValue([]),
    };
    const provider: SummaryProvider = {
      source: "local",
      summarize: vi.fn(),
    };
    const rag = new RagService(search, provider);
    const answer = await rag.answer("anything?");
    expect(answer.sources).toHaveLength(0);
    expect(answer.answer).toMatch(/No relevant messages/i);
    expect(provider.summarize).not.toHaveBeenCalled();
  });

  it("passes top-k context to the provider", async () => {
    const message: Message = {
      id: "m1",
      chatId: "c1",
      chatName: "Team",
      text: "Launch is Friday",
      timestamp: 1,
      type: "text",
      attachments: [],
      links: [],
      workspaceIds: [],
    };
    const search: ISearchService = {
      search: vi.fn().mockResolvedValue({
        query: "when is launch",
        results: [{ message, score: 1, mode: "lexical", snippet: "Launch is Friday" }],
        totalFound: 1,
        durationMs: 2,
        mode: "lexical",
      }),
      suggest: vi.fn().mockResolvedValue([]),
    };
    const provider: SummaryProvider = {
      source: "local",
      summarize: vi.fn().mockResolvedValue({ text: "Friday", actionItems: [] }),
    };
    const rag = new RagService(search, provider);
    const answer = await rag.answer("when is launch");
    expect(provider.summarize).toHaveBeenCalledOnce();
    const [lines, hint] = vi.mocked(provider.summarize).mock.calls[0] ?? [];
    expect(lines?.[0]).toBe("[1] (Team · ?): Launch is Friday");
    expect(hint).toMatch(/Question: when is launch/);
    expect(answer.answer).toBe("Friday");
    expect(answer.sources[0]?.messageId).toBe("m1");
  });
});
