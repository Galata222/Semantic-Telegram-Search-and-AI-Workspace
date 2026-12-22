import { registerHandler } from "./message-router.js";
import { getContainer } from "../services/container.js";
import { getSettings, updateSettings } from "../storage/settings-store.js";
import { ensureSearchIndexMigrated } from "../services/search-index-migration.js";
import { createLogger, AI_LEVELS } from "@telegram-search/shared";
import type { SearchOptions, CreateWorkspaceInput, Summary, Message, Workspace } from "@telegram-search/core";
import type { ParsedMessage } from "../content-scripts/extractor/types.js";
import type { Settings } from "../storage/settings-store.js";
import type { DeepIndexProgress } from "../content-scripts/deep-index.js";
import type { ExtractorHealth } from "../content-scripts/health.js";
import * as googleAuth from "../services/googleAuth.js";
import { sendToTelegramTab, sendToTelegramTabQuiet } from "./telegram-tabs.js";

const SUMMARIES_KEY = "tgs:summaries";

async function readSummaries(): Promise<Summary[]> {
  const stored = await chrome.storage.local.get(SUMMARIES_KEY);
  return (stored[SUMMARIES_KEY] as Summary[] | undefined) ?? [];
}

async function writeSummaries(list: Summary[]): Promise<void> {
  await chrome.storage.local.set({ [SUMMARIES_KEY]: list });
}

const log = createLogger("handlers");

const IDLE_DEEP_INDEX: DeepIndexProgress = {
  status: "idle",
  chatId: null,
  chatName: null,
  rounds: 0,
  batchesSent: 0,
  messagesSeen: 0,
};

let deepIndexStatus: DeepIndexProgress = { ...IDLE_DEEP_INDEX };
let extractorHealth: ExtractorHealth | null = null;
let importCancelRequested = false;

export function initHandlers(): void {
  const c = getContainer();

  // ── Device / battery ─────────────────────────────────────────────────────────

  registerHandler("BATTERY_UPDATED", async () => {
    await c.refreshDeviceProfile();
    return { ok: true };
  });

  // ── Indexing ───────────────────────────────────────────────────────────────

  registerHandler("INDEX_BATCH", async (payload) => {
    const { messages, force } = payload as { messages: ParsedMessage[]; force?: boolean };
    if (!messages?.length) return { added: 0, skipped: 0 };
    const settings = await getSettings();
    // `force` is used by explicit "Index open chat" so it still works when
    // passive live indexing is paused.
    if (!force && !settings.indexingEnabled) return { added: 0, skipped: 0 };

    let scoped = messages;
    if (!force && settings.indexingScope === "active-chats") {
      // Cap the RANGE of chats indexed, not updates to chats already tracked:
      // brand-new chats are skipped, but chats that already have at least one
      // indexed message keep receiving new ones regardless of scope.
      const knownChatIds = new Set(await c.store.getChatIds());
      scoped = messages.filter((m) => knownChatIds.has(m.chatId));
      if (scoped.length < messages.length) {
        log.debug(`Indexing scope "active-chats": skipped ${messages.length - scoped.length} messages from new chats`);
      }
    }
    if (scoped.length === 0) return { added: 0, skipped: messages.length };

    log.debug(`Indexing batch of ${scoped.length}${force ? " (forced)" : ""}`);
    return c.indexer.indexBatch(scoped);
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
    await ensureSearchIndexMigrated();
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

  registerHandler("GET_CHATS", async () => {
    return c.store.getChatInfos();
  });

  registerHandler("GET_SENDERS", async () => {
    return c.store.getSenderNames();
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

  registerHandler("MERGE_WORKSPACES", async (payload) => {
    const { sourceId, targetId } = payload as { sourceId: string; targetId: string };
    return c.workspace.mergeWorkspaces(sourceId, targetId);
  });

  registerHandler("GET_WORKSPACE_MESSAGES", async (payload) => {
    const { workspaceId } = payload as { workspaceId: string };
    return c.store.getMessagesByWorkspaceId(workspaceId);
  });

  registerHandler("SUGGEST_WORKSPACES", async (payload) => {
    const { messageId } = payload as { messageId: string };
    return c.workspace.suggestWorkspacesForMessage(messageId);
  });

  // ── Import ─────────────────────────────────────────────────────────────────

  registerHandler("IMPORT_EXPORT", async (payload) => {
    const { jsonData } = payload as { jsonData: string };
    log.info("Starting import (Telegram Desktop export or extension backup)");
    importCancelRequested = false;
    // Keep the ephemeral MV3 SW alive during long imports.
    void chrome.alarms.create("keepalive", { periodInMinutes: 1 });

    try {
      const result = await c.importer.importExportFile(
        jsonData,
        (progress) => {
          void chrome.runtime
            .sendMessage({ type: "IMPORT_PROGRESS", payload: progress })
            .catch(() => {});
        },
        {
          restoreWorkspace: (ws) => c.workspace.restoreWorkspace(ws).then(() => undefined),
          shouldCancel: () => importCancelRequested,
        },
      );

      log.info(
        `Import ${result.cancelled ? "cancelled" : "complete"}: +${result.added} added, ${result.skipped} skipped` +
          (result.workspacesRestored ? `, ${result.workspacesRestored} workspaces` : ""),
      );
      return result;
    } finally {
      importCancelRequested = false;
      void chrome.alarms.clear("keepalive");
    }
  });

  registerHandler("CANCEL_IMPORT", () => {
    importCancelRequested = true;
    log.info("Import cancel requested");
    return { ok: true };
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

  registerHandler("ASK_RAG", async (payload) => {
    await ensureSearchIndexMigrated();
    const { question, filters, limit } = payload as {
      question: string;
      filters?: SearchOptions["filters"];
      limit?: number;
    };
    const settings = await getSettings();
    let queryVector: number[] | undefined;
    if (settings.aiLevel >= AI_LEVELS.SEMANTIC_RERANK && c.embeddingProvider?.isReady) {
      try {
        const vectors = await c.embeddingProvider.embed([question]);
        queryVector = vectors[0];
      } catch (err) {
        log.warn("RAG query embedding failed, using lexical retrieval:", err);
      }
    }
    return c.rag.answer(question, {
      ...(filters !== undefined && { filters }),
      ...(limit !== undefined && { limit }),
      aiLevel: settings.aiLevel,
      ...(queryVector !== undefined && { queryVector }),
    });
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
    return { json: await buildExportJson() };
  });

  // ── Google account ───────────────────────────────────────────────────────────

  registerHandler("GOOGLE_SIGN_IN", async () => {
    const account = await googleAuth.signIn();
    return updateSettings({ googleAccount: account });
  });

  registerHandler("GOOGLE_SIGN_OUT", async () => {
    await googleAuth.signOut();
    // Local L2/L3 and summaries do not depend on Google — keep aiLevel as-is.
    return updateSettings({ googleAccount: null });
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
      await ensureSearchIndexMigrated();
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
      device: c.embeddingProvider?.device ?? null,
      pendingCount: await c.embeddingQueue.getPendingCount(),
    };
  });

  // ── Jump / context / deep index / extractor health ─────────────────────────

  registerHandler("JUMP_TO_MESSAGE", async (payload) => {
    const { chatId, nativeId } = payload as { chatId: string; nativeId?: string };
    if (!chatId) throw new Error("chatId is required");
    log.info(`Jump to chat=${chatId} nativeId=${nativeId ?? "(none)"}`);
    return sendToTelegramTab({
      type: "JUMP_TO_MESSAGE",
      payload: { chatId, ...(nativeId !== undefined && { nativeId }) },
    });
  });

  registerHandler("GET_MESSAGE_CONTEXT", async (payload) => {
    const { messageId, before = 5, after = 5 } = payload as {
      messageId: string;
      before?: number;
      after?: number;
    };
    const focus = await c.store.getMessage(messageId);
    if (!focus) return { focusId: messageId, messages: [] as Message[] };

    const chatMsgs = (await c.store.getMessagesByChatId(focus.chatId))
      .slice()
      .sort((a, b) => a.timestamp - b.timestamp || a.id.localeCompare(b.id));
    const idx = chatMsgs.findIndex((m) => m.id === messageId);
    if (idx < 0) return { focusId: messageId, messages: [focus] };

    const start = Math.max(0, idx - Math.max(0, before));
    const end = Math.min(chatMsgs.length, idx + Math.max(0, after) + 1);
    return { focusId: messageId, messages: chatMsgs.slice(start, end) };
  });

  registerHandler("START_DEEP_INDEX", async () => {
    deepIndexStatus = {
      ...IDLE_DEEP_INDEX,
      status: "running",
    };
    try {
      await sendToTelegramTab({ type: "START_DEEP_INDEX" });
      return deepIndexStatus;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      deepIndexStatus = {
        ...IDLE_DEEP_INDEX,
        status: "error",
        error: message,
      };
      throw err;
    }
  });

  registerHandler("STOP_DEEP_INDEX", async () => {
    try {
      const progress = await sendToTelegramTabQuiet<DeepIndexProgress>({ type: "STOP_DEEP_INDEX" });
      deepIndexStatus = { ...progress, status: progress.status === "running" ? "cancelled" : progress.status };
    } catch {
      deepIndexStatus = { ...deepIndexStatus, status: "cancelled" };
    }
    return deepIndexStatus;
  });

  registerHandler("GET_DEEP_INDEX_STATUS", () => deepIndexStatus);

  registerHandler("DEEP_INDEX_PROGRESS", (payload) => {
    deepIndexStatus = payload as DeepIndexProgress;
    return { ok: true };
  });

  registerHandler("EXTRACTOR_HEALTH", (payload) => {
    extractorHealth = payload as ExtractorHealth;
    return { ok: true };
  });

  registerHandler("GET_EXTRACTOR_HEALTH", async () => {
    // Prefer a live probe when a Telegram tab is available; fall back to last report.
    // Do not focus the tab — this is polled from the side panel.
    try {
      const live = await sendToTelegramTabQuiet<ExtractorHealth>({ type: "GET_EXTRACTOR_HEALTH" });
      extractorHealth = live;
      return live;
    } catch {
      return (
        extractorHealth ?? {
          ok: false,
          reason: "Open Telegram Web to check extractor health",
          chatRootFound: false,
          chatContextFound: false,
          bubblesFound: 0,
          checkedAt: Date.now(),
        }
      );
    }
  });

  log.info("All handlers registered");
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

interface ExportPayload {
  version: string;
  exportedAt: string;
  stats: { messageCount: number; workspaceCount: number; chatCount: number };
  messages: Omit<Message, "embedding" | "tokens">[];
  workspaces: Workspace[];
}

/** Portable local backup format (messages + workspaces). Embeddings/tokens are regenerated on import. */
async function buildExportJson(): Promise<string> {
  const c = getContainer();
  const [messages, workspaces, chatIds] = await Promise.all([
    c.store.getAllMessages({ limit: 500_000 }),
    c.workspace.listWorkspaces(),
    c.store.getChatIds(),
  ]);

  // Drop embedding vectors and BM25 token bags — they are large and
  // can be regenerated; the export stays human-readable and compact.
  const exportedMessages = messages.map(({ embedding: _e, tokens: _t, ...rest }) => rest);

  const payload: ExportPayload = {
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

  return JSON.stringify(payload, null, 2);
}
