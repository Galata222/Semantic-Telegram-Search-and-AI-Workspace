import type { EmbeddingJob, EmbeddingQueuePersistence } from "@telegram-search/core";
import { db } from "./db.js";

export const embeddingJobStore: EmbeddingQueuePersistence = {
  async load(): Promise<EmbeddingJob[]> {
    const rows = await db.embeddingJobs.toArray();
    return rows.map((r) => ({
      messageId: r.messageId,
      text: r.text,
      priority: r.priority,
    }));
  },

  async saveAll(jobs: EmbeddingJob[]): Promise<void> {
    await db.transaction("rw", db.embeddingJobs, async () => {
      await db.embeddingJobs.clear();
      if (jobs.length > 0) {
        await db.embeddingJobs.bulkPut(
          jobs.map((j) => ({
            messageId: j.messageId,
            text: j.text,
            priority: j.priority,
          })),
        );
      }
    });
  },
};
