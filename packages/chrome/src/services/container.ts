import {
  IndexerService,
  SearchService,
  WorkspaceService,
  ImportService,
  SummaryService,
  EmbeddingQueueService,
} from "@telegram-search/core";
import { HotStore } from "../storage/hot-store.js";
import { chromeAdapter } from "../adapter/ChromeAdapter.js";
import { CompositeSummaryProvider } from "./CompositeSummaryProvider.js";
import { TransformersEmbeddingProvider } from "./TransformersEmbeddingProvider.js";
import { getDeviceProfile } from "./deviceCapability.js";
import { getSettings } from "../storage/settings-store.js";
import { createLogger } from "@telegram-search/shared";
import { AI_LEVELS } from "@telegram-search/shared";

const log = createLogger("container");

export class ServiceContainer {
  readonly store = new HotStore();
  readonly embeddingQueue = new EmbeddingQueueService();
  readonly indexer = new IndexerService(this.store, this.embeddingQueue);
  readonly search = new SearchService(this.store);
  readonly workspace = new WorkspaceService(chromeAdapter, this.store);
  readonly importer = new ImportService(this.indexer);
  readonly summary = new SummaryService(this.store, new CompositeSummaryProvider());

  // Set when Level 2+ is activated
  embeddingProvider: TransformersEmbeddingProvider | null = null;

  constructor() {
    log.info("ServiceContainer initialized");
    // Re-activate embedding pipeline if Level 2+ was already configured
    // before this service-worker activation (SW can be killed and restarted)
    void this._autoActivate();
    void this.refreshDeviceProfile();
  }

  /** Re-read device/battery signals and adapt embedding batch size accordingly. */
  async refreshDeviceProfile(): Promise<void> {
    try {
      const profile = await getDeviceProfile();
      this.embeddingQueue.setDeviceProfile(profile);
      log.debug(
        `Device profile: tier=${profile.tier} batchSize=${profile.batchSize} throttleBackground=${profile.throttleBackground}`,
      );
    } catch (err) {
      log.warn("Failed to read device profile:", err);
    }
  }

  /** Wire in the embedding provider and register the write-back callback. */
  activateEmbeddings(): void {
    if (this.embeddingProvider) return; // idempotent
    this.embeddingProvider = new TransformersEmbeddingProvider();
    this.embeddingQueue.setProvider(
      this.embeddingProvider,
      async (messageId, vector) => {
        const msg = await this.store.getMessage(messageId);
        if (msg) await this.store.putMessage({ ...msg, embedding: vector });
      },
    );
    // Trigger model warm-up in the background so the first search isn't slow
    void this.embeddingProvider.warmup().catch(() => {});
    log.info("Embedding provider activated");
  }

  private async _autoActivate(): Promise<void> {
    try {
      const settings = await getSettings();
      if (settings.aiLevel >= AI_LEVELS.SEMANTIC_RERANK) {
        this.activateEmbeddings();
      }
    } catch {
      // Settings read failure — embeddings stay off
    }
  }
}

let _instance: ServiceContainer | null = null;

export function getContainer(): ServiceContainer {
  if (!_instance) _instance = new ServiceContainer();
  return _instance;
}
