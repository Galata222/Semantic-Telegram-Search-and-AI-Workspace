import type { IIndexerService, IndexStats } from "../interfaces/IndexerService.js";
import type { IStorageService } from "../interfaces/StorageService.js";
import type { IEmbeddingQueue } from "../interfaces/EmbeddingQueue.js";
import type { Message } from "../models/Message.js";
import { stableMessageId, IndexingError } from "@telegram-search/shared";

const STOP_WORDS = new Set([
  "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for",
  "of", "with", "by", "is", "it", "this", "that", "was", "are", "be",
  "as", "i", "you", "he", "she", "we", "they", "not", "no", "my", "me",
  "do", "did", "so", "if", "can", "all", "has", "have", "had", "from",
  "its", "our", "up", "out", "about", "into", "than", "then", "when",
  "just", "will", "also", "what", "who", "get", "been", "were", "now",
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\w\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

export class IndexerService implements IIndexerService {
  constructor(
    private readonly storage: IStorageService,
    private readonly embeddingQueue: IEmbeddingQueue
  ) {}

  async indexMessage(raw: Omit<Message, "id">): Promise<boolean> {
    const id = await stableMessageId(
      raw.chatId,
      String(raw.timestamp) + raw.text.slice(0, 32),
      raw.timestamp
    );

    if (await this.storage.hasMessage(id)) return false;

    const tokens = raw.tokens?.length ? raw.tokens : tokenize(raw.text);
    const message: Message = { ...raw, id, tokens };
    await this.storage.putMessage(message);

    if (message.text.length > 0) {
      await this.embeddingQueue.enqueue({
        messageId: id,
        text: message.text,
        priority: "normal",
      });
    }

    return true;
  }

  async indexBatch(
    messages: Array<Omit<Message, "id">>
  ): Promise<{ added: number; skipped: number }> {
    let added = 0;
    let skipped = 0;

    for (const msg of messages) {
      try {
        const wasAdded = await this.indexMessage(msg);
        if (wasAdded) added++;
        else skipped++;
      } catch (err) {
        throw new IndexingError(
          `Batch indexing failed at timestamp ${msg.timestamp}`,
          { cause: err }
        );
      }
    }

    return { added, skipped };
  }

  async deleteMessage(id: string): Promise<void> {
    await this.storage.deleteMessage(id);
  }

  async deleteChatIndex(chatId: string): Promise<void> {
    const messages = await this.storage.getMessagesByChatId(chatId);
    await Promise.all(messages.map((m) => this.storage.deleteMessage(m.id)));
  }

  async clearAll(): Promise<void> {
    await this.storage.clearAll();
  }

  async getStats(): Promise<IndexStats> {
    const [usage, chatIds] = await Promise.all([
      this.storage.getUsage(),
      this.storage.getChatIds(),
    ]);
    return {
      totalMessages: usage.messageCount,
      totalChats: chatIds.length,
      ...(usage.hotBytes > 0 && { usageBytes: usage.hotBytes }),
      ...(usage.quotaBytes !== undefined && usage.quotaBytes > 0 && { quotaBytes: usage.quotaBytes }),
    };
  }
}
