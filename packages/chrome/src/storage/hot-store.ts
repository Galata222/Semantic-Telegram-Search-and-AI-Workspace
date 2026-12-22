import type { IStorageService, StorageUsage, MessageQuery } from "@telegram-search/core";
import type { Message, IndexedFile } from "@telegram-search/core";
import { db, type ColdChunk } from "./db.js";
import { ColdArchive } from "./cold-archive.js";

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
  private readonly coldArchive = new ColdArchive();
  private coldArchiveReady: Promise<void> | null = null;

  private ensureColdArchive(): Promise<void> {
    if (!this.coldArchiveReady) this.coldArchiveReady = this.coldArchive.init();
    return this.coldArchiveReady;
  }

  async putMessage(message: Message): Promise<void> {
    const hot = await db.messages.get(message.id);
    if (hot) {
      await db.messages.put(message);
      return;
    }

    await this.ensureColdArchive();
    const archived = await db.archivedIds.get(message.id);
    if (archived) {
      await this.coldArchive.replaceMessage(message);
      return;
    }

    await db.messages.put(message);
  }

  /** Write many messages, rewriting each cold chunk at most once. */
  async putMessages(messages: Message[]): Promise<void> {
    if (messages.length === 0) return;

    const ids = messages.map((message) => message.id);
    const hotIds = await idsPresent(db.messages, ids);
    const hot = messages.filter((message) => hotIds.has(message.id));
    const rest = messages.filter((message) => !hotIds.has(message.id));

    if (hot.length > 0) await db.messages.bulkPut(hot);
    if (rest.length === 0) return;

    await this.ensureColdArchive();
    const archivedIds = await idsPresent(db.archivedIds, rest.map((message) => message.id));
    const archived = rest.filter((message) => archivedIds.has(message.id));
    const fresh = rest.filter((message) => !archivedIds.has(message.id));

    if (archived.length > 0) await this.coldArchive.replaceMessages(archived);
    if (fresh.length > 0) await db.messages.bulkPut(fresh);
  }

  async getMessage(id: string): Promise<Message | undefined> {
    const hot = await db.messages.get(id);
    if (hot) return hot;

    await this.ensureColdArchive();
    const record = await db.archivedIds.get(id);
    if (!record) return undefined;
    const messages = await this.coldArchive.retrieveChunk(record.chunkId);
    return messages.find((message) => message.id === id);
  }

  async getMessagesByChatId(chatId: string): Promise<Message[]> {
    const [hot, cold] = await Promise.all([
      db.messages.where("chatId").equals(chatId).toArray(),
      this.getArchivedMessages({ chatIds: [chatId] }),
    ]);
    return dedupeMessages(hot, cold);
  }

  async getMessagesByWorkspaceId(workspaceId: string): Promise<Message[]> {
    // *workspaceIds is a multi-entry index, so .equals() matches any element in the array.
    // Workspace membership isn't reflected in cold chunk metadata, so unlike the chatId/date
    // queries above we can't skip irrelevant chunks — every chunk must be decrypted and
    // filtered in memory to find archived messages that belong to this workspace.
    const [hot, cold] = await Promise.all([
      db.messages.where("workspaceIds").equals(workspaceId).toArray(),
      this.getArchivedMessages({}),
    ]);
    const coldMatches = cold.filter((m) => m.workspaceIds.includes(workspaceId));
    return dedupeMessages(hot, coldMatches);
  }

  async getAllMessages(query?: MessageQuery): Promise<Message[]> {
    let collection = db.messages.orderBy("timestamp").reverse();

    if (query?.dateFrom !== undefined || query?.dateTo !== undefined) {
      const from = query.dateFrom ?? 0;
      const to = query.dateTo ?? Number.MAX_SAFE_INTEGER;
      collection = db.messages
        .where("timestamp")
        .between(from, to, true, true)
        .reverse();
    }

    const offset = query?.offset ?? 0;
    const limit = query?.limit ?? 5000;

    const [hot, cold] = await Promise.all([
      offset > 0
        ? collection.offset(offset).limit(limit).toArray()
        : collection.limit(limit).toArray(),
      this.getArchivedMessages({
        ...(query?.dateFrom !== undefined && { dateFrom: query.dateFrom }),
        ...(query?.dateTo !== undefined && { dateTo: query.dateTo }),
      }),
    ]);

    return dedupeMessages(hot, cold)
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, limit);
  }

  /**
   * Decrypt only the cold chunks relevant to `opts`, using chunk metadata
   * (chatIds / timestamp range) to skip chunks that can't match — avoids
   * paying decryption cost for archived data outside the query's scope.
   */
  private async getArchivedMessages(opts: {
    chatIds?: string[];
    dateFrom?: number;
    dateTo?: number;
  }): Promise<Message[]> {
    const chunks = await db.coldChunks.toArray();
    const relevant = chunks.filter((chunk) => isChunkRelevant(chunk, opts));
    if (relevant.length === 0) return [];

    await this.ensureColdArchive();
    const decrypted = await Promise.all(
      relevant.map((chunk) => this.coldArchive.retrieveChunk(chunk.id))
    );

    let messages = decrypted.flat();
    if (opts.chatIds) {
      const wanted = new Set(opts.chatIds);
      messages = messages.filter((m) => wanted.has(m.chatId));
    }
    if (opts.dateFrom !== undefined) messages = messages.filter((m) => m.timestamp >= opts.dateFrom!);
    if (opts.dateTo !== undefined) messages = messages.filter((m) => m.timestamp <= opts.dateTo!);
    return messages;
  }

  async getChatIds(): Promise<string[]> {
    const [hotKeys, chunks] = await Promise.all([
      db.messages.orderBy("chatId").uniqueKeys(),
      db.coldChunks.toArray(),
    ]);
    // ColdChunk.chatIds is unencrypted metadata, so chats archived out of hot
    // storage entirely can still be found without decrypting anything.
    const ids = new Set<string>(hotKeys.map(String));
    for (const chunk of chunks) {
      for (const id of chunk.chatIds) ids.add(id);
    }
    return [...ids];
  }

  async getChatInfos(): Promise<ChatInfo[]> {
    const chatIds = await this.getChatIds();
    const infos = await Promise.all(
      chatIds.map(async (id) => {
        const messages = await this.getMessagesByChatId(id);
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
    await this.ensureColdArchive();
    await Promise.all([
      db.messages.delete(id),
      this.coldArchive.deleteMessage(id),
    ]);
  }

  async hasMessage(id: string): Promise<boolean> {
    const [hotCount, archived] = await Promise.all([
      db.messages.where("id").equals(id).count(),
      db.archivedIds.get(id),
    ]);
    return hotCount > 0 || archived !== undefined;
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

  async archiveOldMessages(olderThanMs: number): Promise<number> {
    await this.ensureColdArchive();
    return this.coldArchive.runArchiveCycle(olderThanMs);
  }

  async getUsage(): Promise<StorageUsage> {
    const [hotMessageCount, fileCount, coldChunks] = await Promise.all([
      db.messages.count(),
      db.files.count(),
      db.coldChunks.toArray(),
    ]);

    const coldBytes = coldChunks.reduce((sum, c) => sum + c.ciphertext.length, 0);
    const archivedMessageCount = coldChunks.reduce((sum, c) => sum + c.messageCount, 0);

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
      hotBytes, coldBytes,
      messageCount: hotMessageCount + archivedMessageCount,
      fileCount,
      ...(quotaBytes !== undefined && { quotaBytes }),
    };
  }

  async clearAll(): Promise<void> {
    await Promise.all([
      db.messages.clear(),
      db.files.clear(),
      db.coldChunks.clear(),
      db.archivedIds.clear(),
      db.embeddingJobs.clear(),
    ]);
  }

  /** Distinct sender display names present in the hot index (for search filters). */
  async getSenderNames(limit = 200): Promise<string[]> {
    const msgs = await db.messages.limit(20_000).toArray();
    const names = new Set<string>();
    for (const m of msgs) {
      const name = m.senderName?.trim();
      if (name) names.add(name);
      if (names.size >= limit) break;
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  }
}

const ID_LOOKUP_BATCH = 500;

async function idsPresent(
  table: { where: (index: string) => { anyOf: (keys: string[]) => { primaryKeys: () => Promise<unknown[]> } } },
  ids: string[],
): Promise<Set<string>> {
  const found = new Set<string>();
  for (let i = 0; i < ids.length; i += ID_LOOKUP_BATCH) {
    const keys = await table.where("id").anyOf(ids.slice(i, i + ID_LOOKUP_BATCH)).primaryKeys();
    for (const key of keys) found.add(String(key));
  }
  return found;
}

/** Merge hot + cold results, preferring the hot copy when a message exists in both (pre-fix duplicates). */
function dedupeMessages(hot: Message[], cold: Message[]): Message[] {
  const seen = new Set(hot.map((m) => m.id));
  const uniqueCold = cold.filter((m) => !seen.has(m.id));
  return [...hot, ...uniqueCold];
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

/** Cheap pre-filter using chunk metadata only — no decryption needed to rule a chunk out. */
function isChunkRelevant(
  chunk: ColdChunk,
  opts: { chatIds?: string[]; dateFrom?: number; dateTo?: number },
): boolean {
  if (opts.chatIds && !opts.chatIds.some((id) => chunk.chatIds.includes(id))) return false;
  if (opts.dateFrom !== undefined && chunk.newestTimestamp < opts.dateFrom) return false;
  if (opts.dateTo !== undefined && chunk.oldestTimestamp > opts.dateTo) return false;
  return true;
}
