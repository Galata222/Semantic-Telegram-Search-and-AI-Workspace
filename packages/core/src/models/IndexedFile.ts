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

const CODE_EXTENSIONS = new Set([
  "js", "jsx", "ts", "tsx", "py", "java", "c", "cpp", "h", "hpp", "cs",
  "go", "rs", "rb", "php", "swift", "kt", "sh", "sql", "json", "yaml",
  "yml", "html", "css", "scss",
]);

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"]);

/** Classify a file into a coarse, filterable category from its mime type / extension. */
export function categorizeFile(mimeType: string, name: string): FileCategory {
  const mime = mimeType.toLowerCase();
  const ext = name.split(".").pop()?.toLowerCase() ?? "";

  if (mime === "application/pdf" || ext === "pdf") return "pdf";
  if (mime.startsWith("image/") || IMAGE_EXTENSIONS.has(ext)) return "image";
  if (CODE_EXTENSIONS.has(ext)) return "code";
  if (
    mime.startsWith("application/") ||
    ["doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv"].includes(ext)
  ) {
    return "document";
  }
  return "other";
}
