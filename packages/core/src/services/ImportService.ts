import type { IIndexerService } from "../interfaces/IndexerService.js";
import type { Message } from "../models/Message.js";
import { ImportError } from "@telegram-search/shared";

export interface ImportProgress {
  total: number;
  processed: number;
  added: number;
  skipped: number;
  errors: number;
}

export type ProgressCallback = (progress: ImportProgress) => void;

/**
 * Phase 2 — parses official Telegram Desktop JSON export archives
 * and feeds them through the indexer with duplicate detection.
 */
export class ImportService {
  constructor(private readonly indexer: IIndexerService) {}

  async importExportFile(
    jsonData: string,
    onProgress?: ProgressCallback
  ): Promise<ImportProgress> {
    let parsed: TelegramExport;
    try {
      parsed = JSON.parse(jsonData) as TelegramExport;
    } catch (err) {
      throw new ImportError("Invalid Telegram export JSON", { cause: err });
    }

    // Normalise both export shapes into a flat list of chat segments
    const chats = extractChatSegments(parsed);
    if (chats.length === 0) {
      throw new ImportError(
        "Export file missing messages. Expected { messages: [...] } or { chats: { list: [...] } }."
      );
    }

    const totalMessages = chats.reduce((n, c) => n + c.messages.length, 0);
    const progress: ImportProgress = {
      total: totalMessages,
      processed: 0,
      added: 0,
      skipped: 0,
      errors: 0,
    };

    const CHUNK = 50;
    for (const { chatId, chatName, messages } of chats) {
      for (let i = 0; i < messages.length; i += CHUNK) {
        const chunk = messages.slice(i, i + CHUNK);
        const mapped = chunk.flatMap((raw) => {
          try {
            return [mapExportMessage(raw, chatName, chatId)];
          } catch {
            progress.errors++;
            return [];
          }
        });

        const result = await this.indexer.indexBatch(mapped);
        progress.added += result.added;
        progress.skipped += result.skipped;
        progress.processed += chunk.length;
        onProgress?.(progress);
      }
    }

    return progress;
  }
}

/** Single-chat export: { name, id, messages: [...] } */
interface TelegramSingleChatExport {
  id?: string | number;
  name?: string;
  messages: TelegramExportMessage[];
}

/** Full-account export: { chats: { list: [ { name, id, messages }, ... ] } } */
interface TelegramFullExport {
  chats?: {
    list?: TelegramSingleChatExport[];
  };
  // May also contain a top-level messages array (older export versions)
  messages?: TelegramExportMessage[];
  name?: string;
  id?: string | number;
}

type TelegramExport = TelegramFullExport;

interface TelegramExportMessage {
  id: number;
  type: string;
  date: string;
  from?: string;
  from_id?: string;
  text?: string | TelegramTextEntity[];
}

interface TelegramTextEntity {
  type: string;
  text: string;
}

interface ChatSegment {
  chatId: string;
  chatName: string;
  messages: TelegramExportMessage[];
}

/**
 * Flatten either export shape into a uniform list of chat segments.
 *
 * Shape A — single chat:  { name, id, messages: [...] }
 * Shape B — full account: { chats: { list: [ { name, id, messages }, ... ] } }
 */
function extractChatSegments(parsed: TelegramExport): ChatSegment[] {
  const segments: ChatSegment[] = [];

  // Shape B — full-account export
  if (parsed.chats?.list && Array.isArray(parsed.chats.list)) {
    for (const chat of parsed.chats.list) {
      if (Array.isArray(chat.messages) && chat.messages.length > 0) {
        segments.push({
          chatId: String(chat.id ?? "unknown"),
          chatName: chat.name ?? String(chat.id ?? "import"),
          messages: chat.messages,
        });
      }
    }
    return segments;
  }

  // Shape A — single-chat export (or older format with top-level messages)
  if (Array.isArray(parsed.messages) && parsed.messages.length > 0) {
    segments.push({
      chatId: String(parsed.id ?? "import"),
      chatName: parsed.name ?? "import",
      messages: parsed.messages,
    });
  }

  return segments;
}

function mapExportMessage(
  raw: TelegramExportMessage,
  chatName: string,
  chatId: string
): Omit<Message, "id"> {
  const text =
    typeof raw.text === "string"
      ? raw.text
      : Array.isArray(raw.text)
        ? raw.text.map((e) => (typeof e === "string" ? e : e.text)).join("")
        : "";

  return {
    chatId,
    chatName,
    ...(raw.from_id !== undefined && { senderId: raw.from_id }),
    ...(raw.from !== undefined && { senderName: raw.from }),
    text,
    timestamp: new Date(raw.date).getTime(),
    type: "text",
    attachments: [],
    links: [],
    workspaceIds: [],
  };
}
