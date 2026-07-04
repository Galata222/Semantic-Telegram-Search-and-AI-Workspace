import { registerHandler } from "./message-router.js";
import { getContainer } from "../services/container.js";
import { getSettings, updateSettings } from "../storage/settings-store.js";
import { createLogger, AI_LEVELS } from "@telegram-search/shared";
import type { SearchOptions, CreateWorkspaceInput, Summary, Message, Workspace } from "@telegram-search/core";
import type { ParsedMessage } from "../content-scripts/extractor/types.js";
import type { Settings } from "../storage/settings-store.js";
import * as googleAuth from "../services/googleAuth.js";
import * as googleDrive from "../services/googleDrive.js";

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

  // ── Device / battery ─────────────────────────────────────────────────────────

  registerHandler("BATTERY_UPDATED", async () => {
    await c.refreshDeviceProfile();
    return { ok: true };
  });

  // ── Indexing ───────────────────────────────────────────────────────────────

  registerHandler("INDEX_BATCH", async (payload) => {
    const { messages } = payload as { messages: ParsedMessage[] };
    if (!messages?.length) return { added: 0, skipped: 0 };
    const settings = await getSettings();
    if (!settings.indexingEnabled) return { added: 0, skipped: 0 };

    let scoped = messages;
    if (settings.indexingScope === "active-chats") {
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

    log.debug(`Indexing batch of ${scoped.length}`);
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
    log.info("Starting Telegram Desktop export import");

    const result = await c.importer.importExportFile(jsonData, (progress) => {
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
    return { json: await buildExportJson() };
  });

  // ── Google account / Drive sync ─────────────────────────────────────────────

  registerHandler("GOOGLE_SIGN_IN", async () => {
    const account = await googleAuth.signIn();
    return updateSettings({ googleAccount: account });
  });

  registerHandler("GOOGLE_SIGN_OUT", async () => {
    await googleAuth.signOut();
    return updateSettings({ googleAccount: null });
  });

  registerHandler("DRIVE_GET_BACKUP_INFO", async () => {
    return googleDrive.getBackupInfo();
  });

  registerHandler("DRIVE_BACKUP_NOW", async () => {
    return googleDrive.backupToDrive(await buildExportJson());
  });

  registerHandler("DRIVE_RESTORE", async () => {
    const json = await googleDrive.restoreFromDrive();
    return restoreFromExportJson(json);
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
      device: c.embeddingProvider?.device ?? null,
      pendingCount: await c.embeddingQueue.getPendingCount(),
    };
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

/** Shared by the local file export and the Drive backup — same portable format either way. */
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

/**
 * Restore a backup produced by buildExportJson(). Messages are re-indexed
 * through IndexerService so ids are recomputed from content (stable-hash —
 * naturally dedupes against what's already local) and BM25 tokens are
 * regenerated. Workspaces are restored with their original id preserved so
 * restored messages' workspaceIds still resolve.
 */
async function restoreFromExportJson(
  json: string,
): Promise<{ addedMessages: number; skippedMessages: number; workspaceCount: number }> {
  const c = getContainer();
  const parsed = JSON.parse(json) as Partial<ExportPayload>;
  if (!Array.isArray(parsed.messages)) {
    throw new Error("Backup is missing a messages array");
  }

  const toIndex = parsed.messages.map(({ id: _id, ...rest }) => rest);
  const { added, skipped } = await c.indexer.indexBatch(toIndex);

  for (const workspace of parsed.workspaces ?? []) {
    await c.workspace.restoreWorkspace(workspace);
  }

  return {
    addedMessages: added,
    skippedMessages: skipped,
    workspaceCount: parsed.workspaces?.length ?? 0,
  };
}
