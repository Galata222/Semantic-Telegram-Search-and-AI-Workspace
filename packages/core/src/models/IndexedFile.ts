export type FileCategory = "pdf" | "image" | "code" | "document" | "link" | "other";

export interface IndexedFile {
  readonly id: string;
  readonly messageId: string;
  readonly chatId: string;
  readonly chatName: string;
  readonly name: string;
  readonly category: FileCategory;
  readonly mimeType: string;
  readonly sizeBytes?: number;
  readonly timestamp: number;
  readonly senderName?: string;
  readonly url?: string;
  readonly workspaceIds: string[];
}
