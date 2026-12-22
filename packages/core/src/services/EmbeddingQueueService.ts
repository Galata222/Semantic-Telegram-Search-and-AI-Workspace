import type {
  IEmbeddingQueue,
  EmbeddingJob,
  EmbeddingQueuePersistence,
} from "../interfaces/EmbeddingQueue.js";
import { createLogger } from "@telegram-search/shared";
import { EMBEDDING_BATCH_SIZE } from "@telegram-search/shared";

const log = createLogger("embed-queue");

export interface EmbeddingProvider {
  embed(texts: string[]): Promise<number[][]>;
}

export type OnEmbeddingReady = (messageId: string, vector: number[]) => Promise<void>;

/**
 * Priority-aware queue for deferred embedding computation.
 *
 * Phase 1: provider is null — jobs are accepted and discarded gracefully.
 * Phase 2: inject a provider (local ONNX or cloud API) and a callback that
 *          writes vectors back to the message store.
 * Persistence (optional): durable snapshot so MV3 SW kills don't lose the backlog.
 */
export class EmbeddingQueueService implements IEmbeddingQueue {
  private readonly queues: Record<EmbeddingJob["priority"], EmbeddingJob[]> = {
    high: [],
    normal: [],
    background: [],
  };

  private paused = false;
  private processing = false;
  private provider: EmbeddingProvider | null = null;
  private onReady: OnEmbeddingReady | null = null;
  private retryDelayMs = 0;
  private batchSize: number = EMBEDDING_BATCH_SIZE;
  /** When true (e.g. low battery, low-end device), background-priority jobs are held back. */
  private throttleBackground = false;
  private persistence: EmbeddingQueuePersistence | null = null;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly seenIds = new Set<string>();

  /** Wire in a provider at runtime to activate Phase 2 embedding. */
  setProvider(provider: EmbeddingProvider, onReady: OnEmbeddingReady): void {
    this.provider = provider;
    this.onReady = onReady;
    log.info("Embedding provider registered");
    void this.scheduleFlush();
  }

  async setPersistence(persistence: EmbeddingQueuePersistence): Promise<void> {
    this.persistence = persistence;
    try {
      const saved = await persistence.load();
      let restored = 0;
      for (const job of saved) {
        if (this.seenIds.has(job.messageId)) continue;
        this.seenIds.add(job.messageId);
        this.queues[job.priority].push(job);
        restored++;
      }
      if (restored > 0) {
        log.info(`Restored ${restored} embedding jobs from durable queue`);
        if (!this.paused && this.provider) void this.scheduleFlush();
      }
    } catch (err) {
      log.warn("Failed to hydrate embedding queue:", err);
    }
  }

  /**
   * Adapt batching to the current device's capabilities. Called by the
   * platform adapter, which is the only layer with access to navigator/
   * battery signals — this service just consumes the resulting numbers.
   */
  setDeviceProfile(profile: { batchSize: number; throttleBackground: boolean }): void {
    this.batchSize = Math.max(1, profile.batchSize);
    const wasThrottled = this.throttleBackground;
    this.throttleBackground = profile.throttleBackground;
    log.debug(
      `Device profile updated: batchSize=${this.batchSize}, throttleBackground=${this.throttleBackground}`,
    );
    // Resume background jobs immediately if throttling was just lifted.
    if (wasThrottled && !this.throttleBackground && !this.paused && this.provider) {
      void this.scheduleFlush();
    }
  }

  enqueue(job: EmbeddingJob): Promise<void> {
    if (this.seenIds.has(job.messageId)) return Promise.resolve();
    this.seenIds.add(job.messageId);
    this.queues[job.priority].push(job);
    this.schedulePersist();
    if (!this.paused && !this.processing && this.provider) {
      void this.scheduleFlush();
    }
    return Promise.resolve();
  }

  async flush(batchSize = this.batchSize): Promise<void> {
    if (!this.provider || !this.onReady || this.processing) return;

    const batch = this.drainBatch(batchSize);
    if (batch.length === 0) return;

    this.processing = true;
    try {
      log.debug(`Embedding batch of ${batch.length}`);
      const vectors = await this.provider.embed(batch.map((j) => j.text));
      await Promise.all(
        batch.map((job, i) => this.onReady!(job.messageId, vectors[i] ?? [])),
      );
      for (const job of batch) this.seenIds.delete(job.messageId);
      this.schedulePersist();
      this.retryDelayMs = 0;
    } catch (err) {
      log.error("Embedding batch failed:", err);
      // Re-queue as background priority on failure
      batch.forEach((j) => this.queues.background.push({ ...j, priority: "background" }));
      this.schedulePersist();
      this.retryDelayMs = this.retryDelayMs === 0
        ? 1_000
        : Math.min(this.retryDelayMs * 2, 30_000);
    } finally {
      this.processing = false;
      if (this.pendingCount() > 0) void this.scheduleFlush(this.retryDelayMs);
    }
  }

  getPendingCount(): Promise<number> {
    return Promise.resolve(this.pendingCount());
  }

  pause(): void {
    this.paused = true;
    log.debug("Paused");
  }

  resume(): void {
    this.paused = false;
    if (this.provider && this.pendingCount() > 0) void this.scheduleFlush();
    log.debug("Resumed");
  }

  private pendingCount(): number {
    return (
      this.queues.high.length +
      this.queues.normal.length +
      this.queues.background.length
    );
  }

  private allJobs(): EmbeddingJob[] {
    return [
      ...this.queues.high,
      ...this.queues.normal,
      ...this.queues.background,
    ];
  }

  private schedulePersist(): void {
    if (!this.persistence) return;
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      const snapshot = this.allJobs();
      void this.persistence!.saveAll(snapshot).catch((err: unknown) => {
        log.warn("Failed to persist embedding queue:", err);
      });
    }, 400);
  }

  private drainBatch(size: number): EmbeddingJob[] {
    const priorities = this.throttleBackground
      ? (["high", "normal"] as const)
      : (["high", "normal", "background"] as const);

    const batch: EmbeddingJob[] = [];
    for (const priority of priorities) {
      while (batch.length < size && this.queues[priority].length > 0) {
        batch.push(this.queues[priority].shift()!);
      }
    }
    return batch;
  }

  private scheduleFlush(delayMs = 0): Promise<void> {
    return new Promise((resolve) => {
      if (delayMs === 0 && typeof requestIdleCallback !== "undefined") {
        requestIdleCallback(() => void this.flush().then(resolve));
      } else {
        setTimeout(() => void this.flush().then(resolve), delayMs || 50);
      }
    });
  }
}
