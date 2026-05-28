import type { Message } from "../models/Message.js";
import type { IndexedFile } from "../models/IndexedFile.js";

export interface StorageUsage {
  readonly hotBytes: number;
  readonly coldBytes: number;
  readonly messageCount: number;
  readonly fileCount: number;
  readonly quotaBytes?: number;
}

export interface MessageQuery {
  readonly limit?: number;
  readonly offset?: number;
  readonly dateFrom?: number;
  readonly dateTo?: number;
}

export interface IStorageService {
  putMessage(message: Message): Promise<void>;
  getMessage(id: string): Promise<Message | undefined>;
  getMessagesByChatId(chatId: string): Promise<Message[]>;
  getMessagesByWorkspaceId(workspaceId: string): Promise<Message[]>;
  getAllMessages(query?: MessageQuery): Promise<Message[]>;
  getChatIds(): Promise<string[]>;
  deleteMessage(id: string): Promise<void>;
  hasMessage(id: string): Promise<boolean>;

  /** Update the workspaceIds array of an already-indexed message in-place. */
  updateMessageWorkspaces(messageId: string, workspaceIds: string[]): Promise<void>;

  putFile(file: IndexedFile): Promise<void>;
  getFile(id: string): Promise<IndexedFile | undefined>;
  getFilesByMessageId(messageId: string): Promise<IndexedFile[]>;

  archiveOldMessages(olderThanMs: number): Promise<number>;

  getUsage(): Promise<StorageUsage>;
  clearAll(): Promise<void>;
}
