import { registerHandler } from "./message-router.js";
import { getContainer } from "../services/container.js";
import { getSettings, updateSettings } from "../storage/settings-store.js";
import { createLogger, AI_LEVELS } from "@telegram-search/shared";
import type { SearchOptions, CreateWorkspaceInput, Summary } from "@telegram-search/core";
import type { ParsedMessage } from "../content-scripts/extractor/types.js";
import type { Settings } from "../storage/settings-store.js";

const SUMMARIES_KEY = "tgs:summaries";

async function readSummaries(): Promise<Summary[]> {
  const stored = await chrome.storage.local.get(SUMMARIES_KEY);
  return (stored[SUMMARIES_KEY] as Summary[] | undefined) ?? [];
}

async function writeSummaries(list: Summary[]): Promise<void> {
  await chrome.storage.local.set({ [SUMMARIES_KEY]: list });
}

const log = createLogger("handlers");

export function initHandlers(): void {
  const c = getContainer();

  // ── Indexing ───────────────────────────────────────────────────────────────

  registerHandler("INDEX_BATCH", async (payload) => {
    const { messages } = payload as { messages: ParsedMessage[] };
    if (!messages?.length) return { added: 0, skipped: 0 };
    const settings = await getSettings();
    if (!settings.indexingEnabled) return { added: 0, skipped: 0 };
    log.debug(`Indexing batch of ${messages.length}`);
    return c.indexer.indexBatch(messages);
  });

  registerHandler("GET_STATS", async () => {
    return c.indexer.getStats();
  });

  registerHandler("DELETE_CHAT_INDEX", async (payload) => {
    const { chatId } = payload as { chatId: string };
    await c.indexer.deleteChatIndex(chatId);
    return { ok: true };
  });

  registerHandler("CLEAR_ALL_DATA", async () => {
    await c.indexer.clearAll();
    return { ok: true };
  });

  registerHandler("DELETE_WORKSPACE_INDEX", async (payload) => {
    const { workspaceId } = payload as { workspaceId: string };
    // Find every message that references this workspace and strip it
    const messages = await c.store.getMessagesByWorkspaceId(workspaceId);
    await Promise.all(
      messages.map((m) =>
        c.store.updateMessageWorkspaces(
          m.id,
          m.workspaceIds.filter((id) => id !== workspaceId),
        )
      )
    );
    return { ok: true, unlinked: messages.length };
  });

  // ── Search ─────────────────────────────────────────────────────────────────

  registerHandler("SEARCH", async (payload) => {
    const options = payload as SearchOptions;
    log.debug(`Search: "${options.query}"`);

    // Level 2+: embed the query and pass the vector for cosine reranking
    const settings = await getSettings();
    if (settings.aiLevel >= AI_LEVELS.SEMANTIC_RERANK && c.embeddingProvider?.isReady) {
      try {
        const vectors = await c.embeddingProvider.embed([options.query]);
        const queryVector = vectors[0];
        if (queryVector) {
          return c.search.search({ ...options, queryVector, aiLevel: settings.aiLevel });
        }
      } catch (err) {
        log.warn("Query embedding failed, falling back to BM25:", err);
      }
    }

    return c.search.search({ ...options, aiLevel: settings.aiLevel });
  });

  registerHandler("GET_CHAT_IDS", async () => {
    return c.store.getChatIds();
  });

  // ── Workspaces ─────────────────────────────────────────────────────────────

  registerHandler("LIST_WORKSPACES", async () => {
    return c.workspace.listWorkspaces();
  });

  registerHandler("CREATE_WORKSPACE", async (payload) => {
    const input = payload as CreateWorkspaceInput;
    return c.workspace.createWorkspace(input);
  });

  registerHandler("UPDATE_WORKSPACE", async (payload) => {
    const { id, ...patch } = payload as { id: string } & Partial<CreateWorkspaceInput>;
    return c.workspace.updateWorkspace(id, patch);
  });

  registerHandler("DELETE_WORKSPACE", async (payload) => {
    const { id } = payload as { id: string };
    await c.workspace.deleteWorkspace(id);
    return { ok: true };
  });

  registerHandler("ASSIGN_TO_WORKSPACE", async (payload) => {
    const { workspaceId, messageId } = payload as { workspaceId: string; messageId: string };
    await c.workspace.assignItem(workspaceId, messageId);
    return { ok: true };
  });

  registerHandler("REMOVE_FROM_WORKSPACE", async (payload) => {
    const { workspaceId, messageId } = payload as { workspaceId: string; messageId: string };
    await c.workspace.removeItem(workspaceId, messageId);
    return { ok: true };
  });

  registerHandler("PIN_ITEM", async (payload) => {
    const { workspaceId, messageId } = payload as { workspaceId: string; messageId: string };
    await c.workspace.pinItem(workspaceId, messageId);
    return { ok: true };
  });

  registerHandler("UNPIN_ITEM", async (payload) => {
    const { workspaceId, messageId } = payload as { workspaceId: string; messageId: string };
    await c.workspace.unpinItem(workspaceId, messageId);
    return { ok: true };
  });

  // ── Import ─────────────────────────────────────────────────────────────────

  registerHandler("IMPORT_EXPORT", async (payload) => {
    const { jsonData } = payload as { jsonData: string };
    log.info("Starting Telegram Desktop export import");

    let lastProgress = { total: 0, processed: 0, added: 0, skipped: 0, errors: 0 };

    const result = await c.importer.importExportFile(jsonData, (progress) => {
      lastProgress = progress;
      // Broadcast progress to any open side panels
      void chrome.runtime
        .sendMessage({ type: "IMPORT_PROGRESS", payload: progress })
        .catch(() => {});
    });

    log.info(`Import complete: +${result.added} added, ${result.skipped} skipped`);
    return result;
  });

  // ── Summaries ──────────────────────────────────────────────────────────────

  registerHandler("SUMMARIZE_CHAT", async (payload) => {
    const { chatId, hint } = payload as { chatId: string; hint?: string };
    return c.summary.summarizeChat(chatId, hint);
  });

  registerHandler("SUMMARIZE_WORKSPACE", async (payload) => {
    const { workspaceId, hint } = payload as { workspaceId: string; hint?: string };
    return c.summary.summarizeWorkspace(workspaceId, hint);
  });

  registerHandler("SAVE_SUMMARY", async (payload) => {
    const { summary } = payload as { summary: Summary };
    const list = await readSummaries();
    // Replace if same id, otherwise prepend
    const idx = list.findIndex((s) => s.id === summary.id);
    if (idx >= 0) list[idx] = summary;
    else list.unshift(summary);
    await writeSummaries(list);
    return { ok: true };
  });

  registerHandler("DELETE_SUMMARY", async (payload) => {
    const { id } = payload as { id: string };
    const list = await readSummaries();
    await writeSummaries(list.filter((s) => s.id !== id));
    return { ok: true };
  });

  registerHandler("LIST_SUMMARIES", async () => {
    return readSummaries();
  });

  // ── Export ─────────────────────────────────────────────────────────────────

  registerHandler("EXPORT_INDEX", async () => {
    const [messages, workspaces, chatIds] = await Promise.all([
      c.store.getAllMessages({ limit: 500_000 }),
      c.workspace.listWorkspaces(),
      c.store.getChatIds(),
    ]);

    // Drop embedding vectors and BM25 token bags — they are large and
    // can be regenerated; the export stays human-readable and compact.
    const exportedMessages = messages.map(({ embedding: _e, tokens: _t, ...rest }) => rest);

    const payload = {
      version: "1.0",
      exportedAt: new Date().toISOString(),
      stats: {
        messageCount: messages.length,
        workspaceCount: workspaces.length,
        chatCount: chatIds.length,
      },
      messages: exportedMessages,
      workspaces,
    };

    return { json: JSON.stringify(payload, null, 2) };
  });

  // ── Navigation ─────────────────────────────────────────────────────────────

  registerHandler("OPEN_IN_TELEGRAM", async (payload) => {
    const { chatId } = payload as { chatId: string; timestamp: number };

    // Find an already-open Telegram Web tab (any client: /k/, /a/, /z/)
    const [existing] = await chrome.tabs.query({ url: "https://web.telegram.org/*" });

    // Preserve whichever client variant (/k/, /a/, /z/) the user already has open
    const baseUrl = existing?.url
      ? detectClientBase(existing.url)
      : "https://web.telegram.org/k/";

    const url = buildTelegramChatUrl(baseUrl, chatId);

    if (existing?.id !== undefined) {
      await chrome.tabs.update(existing.id, { url, active: true });
      if (existing.windowId !== undefined) {
        await chrome.windows.update(existing.windowId, { focused: true });
      }
      return { tabId: existing.id };
    }

    const created = await chrome.tabs.create({ url });
    return { tabId: created.id };
  });

  // ── Settings ───────────────────────────────────────────────────────────────

  registerHandler("GET_SETTINGS", async () => {
    return getSettings();
  });

  registerHandler("UPDATE_SETTINGS", async (payload) => {
    const patch = payload as Partial<Settings>;
    const updated = await updateSettings(patch);
    if (patch.indexingEnabled === false) c.embeddingQueue.pause();
    if (patch.indexingEnabled === true) c.embeddingQueue.resume();

    // Activate embedding pipeline when user selects Level 2+
    if (patch.aiLevel !== undefined && patch.aiLevel >= AI_LEVELS.SEMANTIC_RERANK) {
      c.activateEmbeddings();
      // Queue all existing messages that don't have an embedding yet (background priority)
      void backfillEmbeddings();
    }

    return updated;
  });

  registerHandler("GET_EMBEDDING_STATUS", async () => {
    return {
      activated: c.embeddingProvider !== null,
      modelReady: c.embeddingProvider?.isReady ?? false,
      modelLoading: c.embeddingProvider?.isLoading ?? false,
      loadError: c.embeddingProvider?.loadError ?? null,
      pendingCount: await c.embeddingQueue.getPendingCount(),
    };
  });

  log.info("All handlers registered");
}

/** Extract the client base URL (e.g. "https://web.telegram.org/a/") from any TG Web tab URL. */
function detectClientBase(tabUrl: string): string {
  // Match /k/, /a/, /z/, or /w/ variants
  const m = tabUrl.match(/^(https:\/\/web\.telegram\.org\/[a-z]\/)/);
  return m?.[1] ?? "https://web.telegram.org/k/";
}

/** Queue all messages that lack an embedding vector for background processing. */
async function backfillEmbeddings(): Promise<void> {
  const c = getContainer();
  if (!c.embeddingProvider) return;
  const messages = await c.store.getAllMessages({ limit: 500_000 });
  const pending = messages.filter((m) => !m.embedding && m.text.length > 0);
  log.info(`Backfilling embeddings for ${pending.length} messages`);
  for (const msg of pending) {
    await c.embeddingQueue.enqueue({ messageId: msg.id, text: msg.text, priority: "background" });
  }
}

function buildTelegramChatUrl(base: string, chatId: string): string {
  // Numeric IDs (positive or negative) go directly as the hash fragment
  if (/^-?\d+$/.test(chatId)) return `${base}#${chatId}`;
  // Usernames get the @ prefix
  return `${base}#@${chatId}`;
}
