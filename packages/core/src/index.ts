// models
export type { Message, MessageType, Attachment } from "./models/Message.js";
export type { Workspace, WorkspaceType } from "./models/Workspace.js";
export type { SearchResult, SearchResponse, RetrievalMode } from "./models/SearchResult.js";
export type { IndexedFile, FileCategory } from "./models/IndexedFile.js";
export { categorizeFile } from "./models/IndexedFile.js";

// interfaces
export type { IIndexerService, IndexStats } from "./interfaces/IndexerService.js";
export type { ISearchService, SearchOptions, SearchFilters } from "./interfaces/SearchService.js";
export type { IStorageService, StorageUsage, MessageQuery } from "./interfaces/StorageService.js";
export type { IWorkspaceService, CreateWorkspaceInput } from "./interfaces/WorkspaceService.js";
export type {
  IEmbeddingQueue,
  EmbeddingJob,
  EmbeddingQueuePersistence,
} from "./interfaces/EmbeddingQueue.js";
export type {
  IPlatformAdapter,
  PlatformStorage,
  PlatformMessaging,
  PlatformMessage,
} from "./interfaces/PlatformAdapter.js";

// services
export { IndexerService, tokenize, normalizeForSearch, TOKENIZER_VERSION } from "./services/IndexerService.js";
export { SearchService } from "./services/SearchService.js";
export { highlightTerms } from "./services/highlight.js";
export { parseTranscriptLine } from "./services/transcript.js";
export { StorageService } from "./services/StorageService.js";
export { WorkspaceService } from "./services/WorkspaceService.js";
export { ImportService, isExtensionBackup } from "./services/ImportService.js";
export type {
  ImportProgress,
  ProgressCallback,
  ImportOptions,
  ExtensionBackup,
} from "./services/ImportService.js";
export { SummaryService } from "./services/SummaryService.js";
export type { Summary, SummarySource, SummaryProvider } from "./services/SummaryService.js";
export { RagService } from "./services/RagService.js";
export type { RagAnswer, RagSource } from "./services/RagService.js";
export { EmbeddingQueueService } from "./services/EmbeddingQueueService.js";
export type { EmbeddingProvider, OnEmbeddingReady } from "./services/EmbeddingQueueService.js";
export { cosineSimilarity } from "./services/similarity.js";
