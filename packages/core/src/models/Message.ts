export type MessageType = "text" | "photo" | "document" | "link" | "sticker" | "voice" | "video";

export interface Message {
  readonly id: string;
  readonly chatId: string;
  readonly chatName: string;
  readonly senderId?: string;
  readonly senderName?: string;
  readonly text: string;
  readonly timestamp: number;
  readonly type: MessageType;
  readonly attachments: Attachment[];
  readonly links: string[];
  readonly workspaceIds: string[];
  /** BM25-ready token bag, populated at index time */
  readonly tokens?: string[];
  /** Embedding vector, populated by embedding queue */
  readonly embedding?: number[];
}

export interface Attachment {
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes?: number;
}
