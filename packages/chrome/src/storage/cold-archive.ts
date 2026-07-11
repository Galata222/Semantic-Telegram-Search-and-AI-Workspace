import { encrypt, decrypt, generateKey, exportKey, importKey } from "@telegram-search/shared";
import { createLogger } from "@telegram-search/shared";
import type { Message } from "@telegram-search/core";
import { db, type ColdChunk } from "./db.js";

const log = createLogger("cold-archive");
const KEY_STORAGE_KEY = "tgs:cold-key";

/**
 * Phase 2 — AES-GCM encrypted cold storage for aged-out messages.
 * Keeps browser IndexedDB quota pressure low for heavy users (FR-26, NFR-9).
 *
 * Key is persisted in chrome.storage.local (small JSON, survives restarts).
 * Encrypted chunks are stored as rows in the coldChunks Dexie table.
 */
export class ColdArchive {
  private key: CryptoKey | null = null;

  async init(): Promise<void> {
    const stored = await chrome.storage.local.get(KEY_STORAGE_KEY);
    const rawArr = stored[KEY_STORAGE_KEY] as number[] | undefined;

    if (rawArr) {
      this.key = await importKey(new Uint8Array(rawArr).buffer);
    } else {
      this.key = await generateKey();
      const raw = await exportKey(this.key);
      await chrome.storage.local.set({
        [KEY_STORAGE_KEY]: Array.from(new Uint8Array(raw)),
      });
    }

    await this.backfillArchivedIds();
    log.info("ColdArchive initialized");
  }

  /** Repairs chunks archived before the archivedIds index existed, so hasMessage() can see them without re-decrypting on every check. */
  private async backfillArchivedIds(): Promise<void> {
    const chunks = await db.coldChunks.toArray();
    for (const chunk of chunks) {
      const indexed = await db.archivedIds.where("chunkId").equals(chunk.id).count();
      if (indexed >= chunk.messageCount) continue;
      const messages = await this.retrieveChunk(chunk.id);
      await db.archivedIds.bulkPut(messages.map((m) => ({ id: m.id, chunkId: chunk.id })));
    }
  }

  async archiveMessages(messages: Message[], chunkId: string): Promise<void> {
    if (!this.key) throw new Error("ColdArchive.init() not called");
    if (messages.length === 0) return;

    const json = JSON.stringify(messages);
    // TextEncoder returns Uint8Array; encrypt accepts BufferSource so .buffer extracts the underlying ArrayBuffer
    const encoded = new TextEncoder().encode(json);
    const { iv, ciphertext } = await encrypt(this.key, encoded.buffer);

    const timestamps = messages.map((m) => m.timestamp);
    const chunk: ColdChunk = {
      id: chunkId,
      iv: Array.from(iv),
      ciphertext: Array.from(new Uint8Array(ciphertext)),
      messageCount: messages.length,
      oldestTimestamp: Math.min(...timestamps),
      newestTimestamp: Math.max(...timestamps),
      createdAt: Date.now(),
      chatIds: [...new Set(messages.map((m) => m.chatId))],
    };

    await db.coldChunks.put(chunk);
    await db.archivedIds.bulkPut(messages.map((m) => ({ id: m.id, chunkId })));
    log.info(`Archived ${messages.length} messages → chunk ${chunkId}`);
  }

  async retrieveChunk(chunkId: string): Promise<Message[]> {
    if (!this.key) throw new Error("ColdArchive.init() not called");

    const chunk = await db.coldChunks.get(chunkId);
    if (!chunk) return [];

    const iv = new Uint8Array(chunk.iv);
    const ciphertext = new Uint8Array(chunk.ciphertext).buffer;
    const decrypted = await decrypt(this.key, iv, ciphertext);
    const json = new TextDecoder().decode(decrypted);
    return JSON.parse(json) as Message[];
  }

  async deleteChunk(chunkId: string): Promise<void> {
    await db.coldChunks.delete(chunkId);
    await db.archivedIds.where("chunkId").equals(chunkId).delete();
  }

  /**
   * Remove a single archived message. Chunks hold many messages in one encrypted
   * blob, so this decrypts the owning chunk, drops the message, and re-encrypts
   * the remainder (or deletes the chunk outright if it was the last message in it).
   * No-op if the id isn't archived.
   */
  async deleteMessage(id: string): Promise<void> {
    const record = await db.archivedIds.get(id);
    if (!record) return;

    const chunk = await db.coldChunks.get(record.chunkId);
    if (!chunk) {
      await db.archivedIds.delete(id);
      return;
    }

    const messages = await this.retrieveChunk(chunk.id);
    const remaining = messages.filter((m) => m.id !== id);

    if (remaining.length === 0) {
      await this.deleteChunk(chunk.id);
      return;
    }

    await this.archiveMessages(remaining, chunk.id);
    await db.archivedIds.delete(id);
  }

  async listChunks(): Promise<Omit<ColdChunk, "iv" | "ciphertext">[]> {
    const chunks = await db.coldChunks.toArray();
    return chunks.map(({ iv: _iv, ciphertext: _ct, ...meta }) => meta);
  }

  /**
   * Move messages older than `olderThanMs` milliseconds from hot store to cold.
   * Returns count of archived messages.
   */
  async runArchiveCycle(olderThanMs: number): Promise<number> {
    const cutoff = Date.now() - olderThanMs;
    const old = await db.messages
      .where("timestamp")
      .below(cutoff)
      .toArray();

    if (old.length === 0) return 0;

    const chunkId = `chunk-${Date.now()}`;
    await this.archiveMessages(old, chunkId);
    await db.messages.bulkDelete(old.map((m) => m.id));
    log.info(`Archive cycle: moved ${old.length} messages to cold storage`);
    return old.length;
  }
}
