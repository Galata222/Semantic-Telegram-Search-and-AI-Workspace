import Dexie, { type Table } from "dexie";
import type { Message, IndexedFile, EmbeddingJob } from "@telegram-search/core";
import { DB_NAME } from "@telegram-search/shared";

export interface ColdChunk {
  id: string;
  iv: number[];
  ciphertext: number[];
  messageCount: number;
  oldestTimestamp: number;
  newestTimestamp: number;
  createdAt: number;
  chatIds: string[];
}

/** Plaintext index of message IDs that live in a cold chunk — lets hasMessage() check archived status without decrypting. */
export interface ArchivedIdRecord {
  id: string;
  chunkId: string;
}

/** Durable embedding backlog row — primary key is messageId. */
export type EmbeddingJobRecord = EmbeddingJob;

export class TelegramSearchDB extends Dexie {
  messages!: Table<Message, string>;
  files!: Table<IndexedFile, string>;
  coldChunks!: Table<ColdChunk, string>;
  archivedIds!: Table<ArchivedIdRecord, string>;
  embeddingJobs!: Table<EmbeddingJobRecord, string>;

  constructor() {
    super(DB_NAME);
    this.version(1).stores({
      messages: "id, chatId, timestamp, *workspaceIds",
      files: "id, messageId, chatId, timestamp, category",
      coldChunks: "id, createdAt",
    });
    this.version(2).stores({
      archivedIds: "id, chunkId",
    });
    this.version(3).stores({
      embeddingJobs: "messageId, priority",
    });
  }
}

export const db = new TelegramSearchDB();
