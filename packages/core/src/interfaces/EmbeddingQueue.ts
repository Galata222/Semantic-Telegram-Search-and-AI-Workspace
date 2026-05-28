export interface EmbeddingJob {
  readonly messageId: string;
  readonly text: string;
  readonly priority: "high" | "normal" | "background";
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
}
