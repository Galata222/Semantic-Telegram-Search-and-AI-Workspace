export class TelegramSearchError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "TelegramSearchError";
  }
}

export class StorageError extends TelegramSearchError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "StorageError";
  }
}

export class IndexingError extends TelegramSearchError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "IndexingError";
  }
}

export class ImportError extends TelegramSearchError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ImportError";
  }
}

export class EmbeddingError extends TelegramSearchError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "EmbeddingError";
  }
}

export class ParseError extends TelegramSearchError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ParseError";
  }
}
