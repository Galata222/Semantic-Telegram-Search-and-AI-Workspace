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
import { LocalExtractiveProvider } from "./LocalExtractiveProvider.js";
import { createLogger } from "@telegram-search/shared";

const log = createLogger("container");

/**
 * Composition root — wires all services together.
 * Created once per service-worker activation and reused until termination.
 */
export class ServiceContainer {
  readonly store = new HotStore();
  readonly embeddingQueue = new EmbeddingQueueService();
  readonly indexer = new IndexerService(this.store, this.embeddingQueue);
  readonly search = new SearchService(this.store);
  readonly workspace = new WorkspaceService(chromeAdapter, this.store);
  readonly importer = new ImportService(this.indexer);
  readonly summary = new SummaryService(this.store, new LocalExtractiveProvider());

  constructor() {
    log.info("ServiceContainer initialized");
  }
}

let _instance: ServiceContainer | null = null;

/**
 * Returns the singleton container, creating it on first call.
 * Safe to call on every message handler — the SW reconstructs the container
 * after termination and Dexie re-opens the same underlying IndexedDB.
 */
export function getContainer(): ServiceContainer {
  if (!_instance) _instance = new ServiceContainer();
  return _instance;
}
