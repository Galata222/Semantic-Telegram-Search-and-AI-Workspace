import type { IIndexerService, IndexStats } from "../interfaces/IndexerService.js";
import type { IStorageService } from "../interfaces/StorageService.js";
import type { IEmbeddingQueue } from "../interfaces/EmbeddingQueue.js";
import type { Message } from "../models/Message.js";
import { categorizeFile, type IndexedFile } from "../models/IndexedFile.js";
import { stableMessageId, IndexingError } from "@telegram-search/shared";

/** Bump when tokenize() changes so stored token bags can be rebuilt. */
export const TOKENIZER_VERSION = 2;

const STOP_WORDS = new Set([
  "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for",
  "of", "with", "by", "is", "it", "this", "that", "was", "are", "be",
  "as", "i", "you", "he", "she", "we", "they", "not", "no", "my", "me",
  "do", "did", "so", "if", "can", "all", "has", "have", "had", "from",
  "its", "our", "up", "out", "about", "into", "than", "then", "when",
  "just", "will", "also", "what", "who", "get", "been", "were", "now",
]);

/**
 * Scripts usually written without spaces. Character unigrams and bigrams
 * make substring search work for these languages.
 */
const UNSEGMENTED_CHAR =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const TOKEN_PARTS =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]+|[\p{L}\p{M}\p{N}_]+/gu;

const ARABIC_DIACRITICS = /[\u064B-\u065F\u0670]/g;

/**
 * BM25 tokenizer with a multilingual path:
 * - NFKC, then letter/number words, including combining marks
 * - Arabic letter folding so common spelling variants match
 * - Unsegmented scripts: character unigrams + bigrams
 */
export function tokenize(text: string): string[] {
  const normalized = normalizeForSearch(text);
  const tokens: string[] = [];
  const parts = normalized.match(TOKEN_PARTS) ?? [];

  for (const part of parts) {
    if (UNSEGMENTED_CHAR.test(part)) {
      for (let i = 0; i < part.length; i++) {
        tokens.push(part[i]!);
        if (i + 1 < part.length) tokens.push(part.slice(i, i + 2));
      }
    } else if (part.length > 1 && !STOP_WORDS.has(part)) {
      tokens.push(part);
    }
  }

  return tokens;
}

export function normalizeForSearch(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\u0640/g, "")
    .replace(ARABIC_DIACRITICS, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه");
}

export class IndexerService implements IIndexerService {
  constructor(
    private readonly storage: IStorageService,
    private readonly embeddingQueue: IEmbeddingQueue
  ) {}

  async indexMessage(raw: Omit<Message, "id">): Promise<boolean> {
    // Prefer Telegram's own message id when the extractor found one — it's
    // stable across re-extractions, whereas the timestamp fallback below
    // depends on a real parsed timestamp (the extractor withholds messages
    // that have neither, precisely so a volatile identity never lands here).
    const id = raw.nativeId
      ? await stableMessageId(raw.chatId, raw.nativeId, 0)
      : await stableMessageId(
          raw.chatId,
          String(raw.timestamp) + raw.text.slice(0, 32),
          raw.timestamp
        );

    if (await this.storage.hasMessage(id)) return false;

    const tokens = raw.tokens?.length ? raw.tokens : tokenize(raw.text);
    const message: Message = { ...raw, id, tokens };
    await this.storage.putMessage(message);
    await this.indexFiles(message);

    if (message.text.length > 0) {
      await this.embeddingQueue.enqueue({
        messageId: id,
        text: message.text,
        priority: "normal",
      });
    }

    return true;
  }

  /** Materialise a message's attachments and links as independently retrievable IndexedFile rows. */
  private async indexFiles(message: Message): Promise<void> {
    const files: IndexedFile[] = message.attachments.map((att, i) => ({
      id: `${message.id}:file:${i}`,
      messageId: message.id,
      chatId: message.chatId,
      chatName: message.chatName,
      name: att.name,
      category: categorizeFile(att.mimeType, att.name),
      mimeType: att.mimeType,
      ...(att.sizeBytes !== undefined && { sizeBytes: att.sizeBytes }),
      timestamp: message.timestamp,
      ...(message.senderName !== undefined && { senderName: message.senderName }),
      workspaceIds: [],
    }));

    message.links.forEach((url, i) => {
      files.push({
        id: `${message.id}:link:${i}`,
        messageId: message.id,
        chatId: message.chatId,
        chatName: message.chatName,
        name: url,
        category: "link",
        mimeType: "text/uri-list",
        timestamp: message.timestamp,
        ...(message.senderName !== undefined && { senderName: message.senderName }),
        url,
        workspaceIds: [],
      });
    });

    for (const file of files) {
      await this.storage.putFile(file);
    }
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
