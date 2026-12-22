import type { IIndexerService } from "../interfaces/IndexerService.js";
import type { Message, MessageType, Attachment } from "../models/Message.js";
import type { Workspace } from "../models/Workspace.js";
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
  workspacesRestored?: number;
  /** True when the user aborted mid-import; partial commits are kept. */
  cancelled?: boolean;
}

export type ProgressCallback = (progress: ImportProgress) => void;

export interface ImportOptions {
  /** Restore workspaces with stable ids when importing an extension backup. */
  restoreWorkspace?: (workspace: Workspace) => Promise<void>;
  /** Polled between chunks — return true to stop safely after the current chunk. */
  shouldCancel?: () => boolean;
}

/** Detect our own portable backup shape (not Telegram Desktop export). */
export function isExtensionBackup(parsed: unknown): parsed is ExtensionBackup {
  if (!parsed || typeof parsed !== "object") return false;
  const obj = parsed as Record<string, unknown>;
  return (
    typeof obj.version === "string" &&
    Array.isArray(obj.messages) &&
    // Telegram Desktop single-chat exports also have messages[], but not version + workspaces.
    (Array.isArray(obj.workspaces) || typeof obj.exportedAt === "string")
  );
}

export interface ExtensionBackup {
  version: string;
  exportedAt?: string;
  messages: Array<Omit<Message, "embedding" | "tokens"> & { id?: string }>;
  workspaces?: Workspace[];
}

/**
 * Parses official Telegram Desktop JSON export archives — and this extension's
 * own portable backup JSON — and feeds them through the indexer with dedup.
 */
export class ImportService {
  constructor(private readonly indexer: IIndexerService) {}

  async importExportFile(
    jsonData: string,
    onProgress?: ProgressCallback,
    options?: ImportOptions,
  ): Promise<ImportProgress> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonData);
    } catch (err) {
      throw new ImportError("Invalid Telegram export JSON", { cause: err });
    }

    if (isExtensionBackup(parsed)) {
      return this.importExtensionBackup(parsed, onProgress, options);
    }

    const tg = parsed as TelegramExport;

    // Normalise both export shapes into a flat list of chat segments
    const chats = extractChatSegments(tg);
    if (chats.length === 0) {
      throw new ImportError(
        "Export file missing messages. Expected a Telegram Desktop export or an extension backup JSON.",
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
        if (options?.shouldCancel?.()) {
          progress.cancelled = true;
          onProgress?.(progress);
          return progress;
        }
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

  private async importExtensionBackup(
    backup: ExtensionBackup,
    onProgress?: ProgressCallback,
    options?: ImportOptions,
  ): Promise<ImportProgress> {
    let workspacesRestored = 0;
    if (options?.restoreWorkspace && Array.isArray(backup.workspaces)) {
      for (const ws of backup.workspaces) {
        if (options?.shouldCancel?.()) break;
        try {
          await options.restoreWorkspace(ws);
          workspacesRestored++;
        } catch {
          // Continue restoring remaining workspaces
        }
      }
    }

    const progress: ImportProgress = {
      total: backup.messages.length,
      processed: 0,
      added: 0,
      skipped: 0,
      errors: 0,
      errorDetails: [],
      workspacesRestored,
    };

    const CHUNK = 50;
    for (let i = 0; i < backup.messages.length; i += CHUNK) {
      if (options?.shouldCancel?.()) {
        progress.cancelled = true;
        onProgress?.(progress);
        return progress;
      }
      const chunk = backup.messages.slice(i, i + CHUNK);
      const mapped = chunk.flatMap((raw) => {
        try {
          const rest = { ...raw };
          delete (rest as { id?: string }).id;
          return [rest as Omit<Message, "id">];
        } catch (err) {
          progress.errors++;
          if (progress.errorDetails.length < MAX_ERROR_DETAILS) {
            progress.errorDetails.push({
              chatId: raw.chatId ?? "unknown",
              messageId: 0,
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
