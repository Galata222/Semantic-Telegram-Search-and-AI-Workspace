import { tokenize, TOKENIZER_VERSION } from "@telegram-search/core";
import { AI_LEVELS, createLogger } from "@telegram-search/shared";
import { getContainer } from "./container.js";
import { getSettings } from "../storage/settings-store.js";

const log = createLogger("search-index");

export const EMBEDDING_MODEL_ID = "Xenova/paraphrase-multilingual-MiniLM-L12-v2";
const INDEX_META_KEY = "tgs:search-index";

interface SearchIndexMeta {
  tokenizer: number;
  embeddingModel: string;
}

let migration: Promise<void> | null = null;

/** Rebuild stored tokens and embeddings when the tokenizer or model changes. */
export function ensureSearchIndexMigrated(): Promise<void> {
  if (!migration) {
    migration = migrateSearchIndex().catch((err: unknown) => {
      migration = null;
      throw err;
    });
  }
  return migration;
}

async function migrateSearchIndex(): Promise<void> {
  const stored = await chrome.storage.local.get(INDEX_META_KEY);
  const meta = stored[INDEX_META_KEY] as SearchIndexMeta | undefined;
  const tokenizerStale = meta?.tokenizer !== TOKENIZER_VERSION;
  const modelStale = meta?.embeddingModel !== EMBEDDING_MODEL_ID;
  if (!tokenizerStale && !modelStale) return;

  const container = getContainer();
  const messages = await container.store.getAllMessages({ limit: 500_000 });
  log.info(
    `Rebuilding search index for ${messages.length} messages` +
      `${tokenizerStale ? " (tokenizer)" : ""}${modelStale ? " (embedding model)" : ""}`,
  );

  const rewritten = messages.map((message) => {
    const tokens = tokenize(message.text);
    if (!modelStale) return { ...message, tokens };
    const next = { ...message, tokens };
    delete next.embedding;
    return next;
  });
  await container.store.putMessages(rewritten);

  const next: SearchIndexMeta = {
    tokenizer: TOKENIZER_VERSION,
    embeddingModel: EMBEDDING_MODEL_ID,
  };
  await chrome.storage.local.set({ [INDEX_META_KEY]: next });

  if (!modelStale) return;

  const settings = await getSettings();
  if (settings.aiLevel < AI_LEVELS.SEMANTIC_RERANK) return;

  container.activateEmbeddings();
  const pending = messages.filter((message) => message.text.length > 0);
  for (const message of pending) {
    await container.embeddingQueue.enqueue({
      messageId: message.id,
      text: message.text,
      priority: "background",
    });
  }
  log.info(`Queued ${pending.length} messages for multilingual re-embedding`);
}
