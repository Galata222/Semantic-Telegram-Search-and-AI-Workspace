import type { IStorageService, StorageUsage, MessageQuery } from "@telegram-search/core";
import type { Message, IndexedFile } from "@telegram-search/core";
import { db } from "./db.js";

export interface ChatInfo {
  readonly id: string;
  readonly name: string;
  readonly messageCount: number;
  readonly latestTimestamp: number;
}

/**
 * Phase 1 hot store — IndexedDB via Dexie.
 * getAllMessages() powers the BM25 search in SearchService.
 */
export class HotStore implements IStorageService {
  async putMessage(message: Message): Promise<void> {
    await db.messages.put(message);
  }

  async getMessage(id: string): Promise<Message | undefined> {
    return db.messages.get(id);
  }

  async getMessagesByChatId(chatId: string): Promise<Message[]> {
    return db.messages.where("chatId").equals(chatId).toArray();
  }

  async getMessagesByWorkspaceId(workspaceId: string): Promise<Message[]> {
    // *workspaceIds is a multi-entry index, so .equals() matches any element in the array
    return db.messages.where("workspaceIds").equals(workspaceId).toArray();
  }

  async getAllMessages(query?: MessageQuery): Promise<Message[]> {
    let collection = db.messages.orderBy("timestamp").reverse();

    if (query?.dateFrom !== undefined || query?.dateTo !== undefined) {
      const from = query.dateFrom ?? 0;
      const to = query.dateTo ?? Number.MAX_SAFE_INTEGER;
      collection = db.messages
        .where("timestamp")
        .between(from, to, true, true)
        .reverse() as typeof collection;
    }

    const offset = query?.offset ?? 0;
    const limit = query?.limit ?? 5000;

    if (offset > 0) {
      return collection.offset(offset).limit(limit).toArray();
    }
    return collection.limit(limit).toArray();
  }

  async getChatIds(): Promise<string[]> {
    const keys = await db.messages.orderBy("chatId").uniqueKeys();
    return keys.map(String);
  }

  async getChatInfos(): Promise<ChatInfo[]> {
    const keys = await db.messages.orderBy("chatId").uniqueKeys();
    const chatIds = keys.map(String);
    const infos = await Promise.all(
      chatIds.map(async (id) => {
        const messages = await db.messages.where("chatId").equals(id).toArray();
        return {
          id,
          name: chooseChatDisplayName(id, messages),
          messageCount: messages.length,
          latestTimestamp: messages.reduce((latest, msg) => Math.max(latest, msg.timestamp), 0),
        };
      })
    );
    return infos.sort((a, b) => {
      const byName = a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
      return byName !== 0 ? byName : a.id.localeCompare(b.id);
    });
  }

  async deleteMessage(id: string): Promise<void> {
    await db.messages.delete(id);
  }

  async hasMessage(id: string): Promise<boolean> {
    const count = await db.messages.where("id").equals(id).count();
    return count > 0;
  }

  async updateMessageWorkspaces(messageId: string, workspaceIds: string[]): Promise<void> {
    await db.messages.update(messageId, { workspaceIds });
  }

  async putFile(file: IndexedFile): Promise<void> {
    await db.files.put(file);
  }

  async getFile(id: string): Promise<IndexedFile | undefined> {
    return db.files.get(id);
  }

  async getFilesByMessageId(messageId: string): Promise<IndexedFile[]> {
    return db.files.where("messageId").equals(messageId).toArray();
  }

  async archiveOldMessages(_olderThanMs: number): Promise<number> {
    return 0;
  }

  async getUsage(): Promise<StorageUsage> {
    const [messageCount, fileCount] = await Promise.all([
      db.messages.count(),
      db.files.count(),
    ]);

    let hotBytes = 0;
    let quotaBytes: number | undefined;
    try {
      const estimate = await navigator.storage.estimate();
      hotBytes = estimate.usage ?? 0;
      quotaBytes = estimate.quota ?? undefined;
    } catch {
      // Not available in all contexts
    }

    return {
      hotBytes, coldBytes: 0, messageCount, fileCount,
      ...(quotaBytes !== undefined && { quotaBytes }),
    };
  }

  async clearAll(): Promise<void> {
    await Promise.all([
      db.messages.clear(),
      db.files.clear(),
      db.coldChunks.clear(),
    ]);
  }
}

function chooseChatDisplayName(chatId: string, messages: Message[]): string {
  let latestNamedChat: { name: string; timestamp: number } | undefined;
  for (const msg of messages) {
    const name = msg.chatName.trim();
    if (!name || isChatIdLabel(name, chatId)) continue;
    if (!latestNamedChat || msg.timestamp > latestNamedChat.timestamp) {
      latestNamedChat = { name, timestamp: msg.timestamp };
    }
  }

  if (latestNamedChat) return latestNamedChat.name;

  return formatChatFallback(chatId);
}

function isChatIdLabel(name: string, chatId: string): boolean {
  const normalize = (value: string) => value.trim().replace(/^@/, "").toLowerCase();
  return normalize(name) === normalize(chatId);
}

function formatChatFallback(chatId: string): string {
  const trimmed = chatId.trim();
  if (!trimmed) return "Unknown chat";
  if (/^-?\d+$/.test(trimmed)) return "Unknown chat";
  return trimmed.startsWith("@") ? trimmed : `@${trimmed}`;
}
