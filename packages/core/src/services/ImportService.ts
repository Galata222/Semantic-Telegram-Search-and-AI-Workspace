import type { IIndexerService } from "../interfaces/IndexerService.js";
import type { Message, MessageType, Attachment } from "../models/Message.js";
import { ImportError } from "@telegram-search/shared";

export interface ImportErrorDetail {
  readonly chatId: string;
  readonly messageId: number;
  readonly reason: string;
}

// Cap detail collection so a pathological export can't blow up memory —
// the aggregate `errors` count above stays accurate regardless.
const MAX_ERROR_DETAILS = 100;

export interface ImportProgress {
  total: number;
  processed: number;
  added: number;
  skipped: number;
  errors: number;
  errorDetails: ImportErrorDetail[];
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
      errorDetails: [],
    };

    const CHUNK = 50;
    for (const { chatId, chatName, messages } of chats) {
      for (let i = 0; i < messages.length; i += CHUNK) {
        const chunk = messages.slice(i, i + CHUNK);
        const mapped = chunk.flatMap((raw) => {
          try {
            return [mapExportMessage(raw, chatName, chatId)];
          } catch (err) {
            progress.errors++;
            if (progress.errorDetails.length < MAX_ERROR_DETAILS) {
              progress.errorDetails.push({
                chatId,
                messageId: raw.id,
                reason: err instanceof Error ? err.message : String(err),
              });
            }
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
  text_entities?: TelegramTextEntity[];
  // Media fields — Telegram Desktop export shape varies by media kind.
  photo?: string;
  file?: string;
  file_name?: string;
  mime_type?: string;
  media_type?: string;
}

interface TelegramTextEntity {
  type: string;
  text: string;
  href?: string;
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
  const entities = raw.text_entities ?? (Array.isArray(raw.text) ? raw.text : undefined);

  const text =
    typeof raw.text === "string"
      ? raw.text
      : entities
        ? entities.map((e) => (typeof e === "string" ? e : e.text)).join("")
        : "";

  const links = extractLinks(entities, text);
  const attachments = extractAttachments(raw);

  return {
    chatId,
    chatName,
    ...(raw.from_id !== undefined && { senderId: raw.from_id }),
    ...(raw.from !== undefined && { senderName: raw.from }),
    // Telegram's own message id, so an export overlapping with live-indexed
    // history dedupes against it instead of creating a duplicate row.
    nativeId: String(raw.id),
    text,
    timestamp: new Date(raw.date).getTime(),
    type: detectExportType(raw, attachments, links),
    attachments,
    links,
    workspaceIds: [],
  };
}

const URL_PATTERN = /https?:\/\/[^\s<>"]+/g;

/** Pull URLs from Telegram's structured text entities, falling back to a plain regex scan. */
function extractLinks(entities: TelegramTextEntity[] | undefined, plainText: string): string[] {
  const links = new Set<string>();

  for (const entity of entities ?? []) {
    if (entity.type === "text_link" && entity.href) links.add(entity.href);
    else if (entity.type === "link" && entity.text) links.add(entity.text);
  }

  for (const match of plainText.matchAll(URL_PATTERN)) {
    links.add(match[0]);
  }

  return Array.from(links);
}

const EXT_MIME: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  mp4: "video/mp4",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  zip: "application/zip",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

function extractAttachments(raw: TelegramExportMessage): Attachment[] {
  const attachments: Attachment[] = [];

  if (raw.photo) {
    attachments.push({ name: basename(raw.photo) || "photo", mimeType: "image/jpeg" });
  }

  if (raw.file) {
    const name = raw.file_name ?? basename(raw.file) ?? "file";
    const ext = name.split(".").pop()?.toLowerCase() ?? "";
    const mimeType = raw.mime_type ?? EXT_MIME[ext] ?? "application/octet-stream";
    attachments.push({ name, mimeType });
  }

  return attachments;
}

function basename(path: string): string | undefined {
  return path.split(/[/\\]/).pop();
}

function detectExportType(
  raw: TelegramExportMessage,
  attachments: Attachment[],
  links: string[],
): MessageType {
  switch (raw.media_type) {
    case "sticker": return "sticker";
    case "voice_message": return "voice";
    case "video_message":
    case "video_file": return "video";
    case "audio_file": return "voice";
  }
  if (raw.photo) return "photo";
  if (raw.file) return "document";
  if (attachments.length > 0) return attachments[0]!.mimeType.startsWith("image/") ? "photo" : "document";
  if (links.length > 0) return "link";
  return "text";
}
