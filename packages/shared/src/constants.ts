export const DB_NAME = "telegram-search-hot";
export const DB_VERSION = 1;

export const COLD_ARCHIVE_PREFIX = "tgs-cold-";
export const EMBEDDING_BATCH_SIZE = 32;
export const MAX_QUERY_LENGTH = 500;
export const DEDUP_HASH_ALGO = "SHA-256";

export const AI_LEVELS = {
  LEXICAL: 1,
  SEMANTIC_RERANK: 2,
  FULL_SEMANTIC: 3,
} as const;

export type AiLevel = (typeof AI_LEVELS)[keyof typeof AI_LEVELS];
