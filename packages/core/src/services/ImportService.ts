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

    if (!parsed.messages || !Array.isArray(parsed.messages)) {
      throw new ImportError("Export file missing messages array");
    }

    const progress: ImportProgress = {
      total: parsed.messages.length,
      processed: 0,
      added: 0,
      skipped: 0,
      errors: 0,
    };

    const CHUNK = 50;
    for (let i = 0; i < parsed.messages.length; i += CHUNK) {
      const chunk = parsed.messages.slice(i, i + CHUNK);
      const mapped = chunk.flatMap((raw) => {
        try {
          return [mapExportMessage(raw, parsed.name ?? "import", parsed.id ?? "0")];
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

    return progress;
  }
}

interface TelegramExport {
  id?: string;
  name?: string;
  messages: TelegramExportMessage[];
}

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
