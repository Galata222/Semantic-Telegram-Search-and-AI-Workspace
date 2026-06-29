import type { IStorageService, StorageUsage, MessageQuery } from "../interfaces/StorageService.js";
import type { IPlatformAdapter } from "../interfaces/PlatformAdapter.js";
import type { Message } from "../models/Message.js";
import type { IndexedFile } from "../models/IndexedFile.js";

const KEY = {
  msg: (id: string) => `msg:${id}`,
  file: (id: string) => `file:${id}`,
  chat: (chatId: string) => `chat:${chatId}:ids`,
  chatList: "chat:list",
} as const;

/**
 * Lightweight platform-adapter-backed storage for small metadata.
 * For large message corpora, prefer HotStore (Dexie/IndexedDB) in the
 * chrome package. getAllMessages() is intentionally limited here.
 */
export class StorageService implements IStorageService {
  constructor(private readonly adapter: IPlatformAdapter) {}

  async putMessage(message: Message): Promise<void> {
    await this.adapter.storage.set(KEY.msg(message.id), message);
    const ids = (await this.adapter.storage.get<string[]>(KEY.chat(message.chatId))) ?? [];
    if (!ids.includes(message.id)) {
      await this.adapter.storage.set(KEY.chat(message.chatId), [...ids, message.id]);
    }
    const chatList = (await this.adapter.storage.get<string[]>(KEY.chatList)) ?? [];
    if (!chatList.includes(message.chatId)) {
      await this.adapter.storage.set(KEY.chatList, [...chatList, message.chatId]);
    }
  }

  async getMessage(id: string): Promise<Message | undefined> {
    return this.adapter.storage.get<Message>(KEY.msg(id));
  }

  async getMessagesByChatId(chatId: string): Promise<Message[]> {
    const ids = (await this.adapter.storage.get<string[]>(KEY.chat(chatId))) ?? [];
    const messages = await Promise.all(ids.map((id) => this.getMessage(id)));
    return messages.filter((m): m is Message => m !== undefined);
  }

  async getMessagesByWorkspaceId(workspaceId: string): Promise<Message[]> {
    const all = await this.getAllMessages();
    return all.filter((m) => m.workspaceIds.includes(workspaceId));
  }

  async getAllMessages(query?: MessageQuery): Promise<Message[]> {
    const chatIds = await this.getChatIds();
    const groups = await Promise.all(chatIds.map((cid) => this.getMessagesByChatId(cid)));
    let all = groups.flat();
    if (query?.dateFrom !== undefined) all = all.filter((m) => m.timestamp >= query.dateFrom!);
    if (query?.dateTo !== undefined) all = all.filter((m) => m.timestamp <= query.dateTo!);
    all.sort((a, b) => b.timestamp - a.timestamp);
    const offset = query?.offset ?? 0;
    const limit = query?.limit ?? 5000;
    return all.slice(offset, offset + limit);
  }

  async getChatIds(): Promise<string[]> {
    return (await this.adapter.storage.get<string[]>(KEY.chatList)) ?? [];
  }

  async deleteMessage(id: string): Promise<void> {
    await this.adapter.storage.remove(KEY.msg(id));
  }

  async hasMessage(id: string): Promise<boolean> {
    return (await this.getMessage(id)) !== undefined;
  }

  async updateMessageWorkspaces(messageId: string, workspaceIds: string[]): Promise<void> {
    const msg = await this.getMessage(messageId);
    if (!msg) return;
    await this.adapter.storage.set(KEY.msg(messageId), { ...msg, workspaceIds });
  }

  async putFile(file: IndexedFile): Promise<void> {
    await this.adapter.storage.set(KEY.file(file.id), file);
  }

  async getFile(id: string): Promise<IndexedFile | undefined> {
    return this.adapter.storage.get<IndexedFile>(KEY.file(id));
  }

  getFilesByMessageId(_messageId: string): Promise<IndexedFile[]> {
    return Promise.resolve([]);
  }

  archiveOldMessages(_olderThanMs: number): Promise<number> {
    return Promise.resolve(0);
  }

  getUsage(): Promise<StorageUsage> {
    return Promise.resolve({ hotBytes: 0, coldBytes: 0, messageCount: 0, fileCount: 0 });
  }

  async clearAll(): Promise<void> {
    await this.adapter.storage.clear();
  }
}
