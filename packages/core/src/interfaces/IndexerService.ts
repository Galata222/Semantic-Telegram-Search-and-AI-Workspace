import type { Message } from "../models/Message.js";

export interface IndexStats {
  readonly totalMessages: number;
  readonly totalChats: number;
  readonly lastIndexedAt?: number;
  /** Bytes currently used by this origin (from navigator.storage.estimate) */
  readonly usageBytes?: number;
  /** Total quota bytes available to this origin */
  readonly quotaBytes?: number;
}

export interface IIndexerService {
  /**
   * Index a single parsed message, running deduplication before storage.
   * Returns true if the message was newly added, false if duplicate.
   */
  indexMessage(message: Omit<Message, "id">): Promise<boolean>;

  /** Bulk index, e.g. after a Telegram Desktop import */
  indexBatch(messages: Array<Omit<Message, "id">>): Promise<{ added: number; skipped: number }>;

  deleteMessage(id: string): Promise<void>;

  deleteChatIndex(chatId: string): Promise<void>;

  clearAll(): Promise<void>;

  getStats(): Promise<IndexStats>;
}
