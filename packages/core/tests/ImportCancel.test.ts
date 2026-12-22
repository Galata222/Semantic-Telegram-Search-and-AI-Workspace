import { describe, it, expect, vi } from "vitest";
import { ImportService } from "../src/services/ImportService.js";
import type { IIndexerService } from "../src/interfaces/IndexerService.js";

describe("ImportService cancel", () => {
  it("stops between chunks when shouldCancel returns true", async () => {
    const indexer: IIndexerService = {
      indexMessage: vi.fn(),
      indexBatch: vi.fn().mockResolvedValue({ added: 50, skipped: 0 }),
      deleteMessage: vi.fn(),
      deleteChatIndex: vi.fn(),
      clearAll: vi.fn(),
      getStats: vi.fn(),
    };

    // 120 messages → 3 chunks of 50 with the last partial
    const messages = Array.from({ length: 120 }, (_, i) => ({
      id: i + 1,
      type: "message",
      date: "2024-01-01T00:00:00",
      text: `msg ${i}`,
    }));

    let calls = 0;
    const service = new ImportService(indexer);
    const progress = await service.importExportFile(
      JSON.stringify({ name: "chat", id: "1", messages }),
      undefined,
      {
        shouldCancel: () => {
          calls++;
          // Cancel after the first chunk has been requested
          return calls > 1;
        },
      },
    );

    expect(progress.cancelled).toBe(true);
    expect(progress.processed).toBeLessThan(120);
    expect(progress.added).toBeGreaterThan(0);
  });
});
