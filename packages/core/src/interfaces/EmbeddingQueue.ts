export interface EmbeddingJob {
  readonly messageId: string;
  readonly text: string;
  readonly priority: "high" | "normal" | "background";
}

/** Optional durable store so pending jobs survive MV3 service-worker restarts. */
export interface EmbeddingQueuePersistence {
  load(): Promise<EmbeddingJob[]>;
  /** Replace the full durable snapshot of pending jobs. */
  saveAll(jobs: EmbeddingJob[]): Promise<void>;
}

export interface IEmbeddingQueue {
  /**
   * Enqueue text for embedding. Heavy work runs during idle time
   * so it never blocks the immediate retrieval path (FR-10).
   */
  enqueue(job: EmbeddingJob): Promise<void>;

  /** Process up to `batchSize` pending jobs */
  flush(batchSize?: number): Promise<void>;

  getPendingCount(): Promise<number>;

  pause(): void;
  resume(): void;

  /** Attach persistence and hydrate any previously saved jobs. */
  setPersistence?(persistence: EmbeddingQueuePersistence): Promise<void>;
}
