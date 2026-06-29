import { registerHandler, sendToContent } from "./message-router.js";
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

  registerHandler("OPEN_IN_TELEGRAM", async (payload, sender) => {
    const { chatId, chatName, timestamp } = payload as {
      chatId: string;
      timestamp: number;
      chatName?: string;
    };
    const existing = await findTelegramTab(sender);
    const hashCandidates = buildTelegramChatHashCandidates(chatId);
    const hash = hashCandidates[0]!;
    const baseUrl = chooseTelegramBaseUrl(existing?.url, hash);
    const url = buildTelegramChatUrl(baseUrl, hash);
    const navigationPayload = {
      hash,
      hashCandidates,
      ...(chatName !== undefined && { chatName }),
      timestamp,
    };

    log.info("Opening Telegram result:", { chatId, hashCandidates, url });

    if (existing?.id !== undefined) {
      await chrome.tabs.update(existing.id, { active: true });
      if (existing.windowId !== undefined) {
        await chrome.windows.update(existing.windowId, { focused: true });
      }

      let inPageSucceeded = false;
      try {
        const result = await sendToContent(existing.id, {
          type: "NAVIGATE_TO_CHAT",
          payload: navigationPayload,
        } as never);
        inPageSucceeded = !isFailedNavigation(result);
      } catch {
        // Content script not ready — drop through to forced reload
      }

      if (!inPageSucceeded) {
        // TG Web's router only parses the URL hash on bootstrap, AND it frequently
        // restores the previous chat from localStorage over the hash. So before
        // reloading we hand the navigation intent to the content script through
        // chrome.storage.local, which it picks up after bootstrap and clicks the
        // matching chat row.
        await setPendingNav({ chatId, chatName, hash, hashCandidates });
        await forceReloadToUrl(existing.id, existing.url, url);
      }
      return { tabId: existing.id, url };
    }

    const created = await chrome.tabs.create({ url, active: true });
    if (created.windowId !== undefined) {
      await chrome.windows.update(created.windowId, { focused: true });
    }
    return { tabId: created.id, url };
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

const TELEGRAM_WEB_TAB_URL = "https://web.telegram.org/*";
const DEFAULT_TELEGRAM_BASE_URL = "https://web.telegram.org/k/";

async function findTelegramTab(
  sender: chrome.runtime.MessageSender,
): Promise<chrome.tabs.Tab | undefined> {
  const currentWindowTabs = await chrome.tabs.query({
    url: TELEGRAM_WEB_TAB_URL,
    currentWindow: true,
  });
  const activeCurrentWindowTab = currentWindowTabs.find((tab) => tab.active);
  if (activeCurrentWindowTab) return activeCurrentWindowTab;
  if (currentWindowTabs.length > 0) return currentWindowTabs[0];

  if (sender.tab?.windowId !== undefined) {
    const senderWindowTabs = await chrome.tabs.query({
      url: TELEGRAM_WEB_TAB_URL,
      windowId: sender.tab.windowId,
    });
    if (senderWindowTabs.length > 0) return senderWindowTabs[0];
  }

  const allTelegramTabs = await chrome.tabs.query({ url: TELEGRAM_WEB_TAB_URL });
  return allTelegramTabs.find((tab) => tab.active) ?? allTelegramTabs[0];
}

/** Extract the client base URL (e.g. "https://web.telegram.org/a/") from any TG Web tab URL. */
function detectClientBase(tabUrl: string): string {
  try {
    const url = new URL(tabUrl);
    if (url.origin !== "https://web.telegram.org") {
      return DEFAULT_TELEGRAM_BASE_URL;
    }
    const client = url.pathname.match(/^\/([a-z])\/?/);
    return client?.[1]
      ? `https://web.telegram.org/${client[1]}/`
      : DEFAULT_TELEGRAM_BASE_URL;
  } catch {
    return DEFAULT_TELEGRAM_BASE_URL;
  }
}

function chooseTelegramBaseUrl(tabUrl: string | undefined, hash: string): string {
  if (isNumericTelegramHash(hash)) return DEFAULT_TELEGRAM_BASE_URL;
  return tabUrl ? detectClientBase(tabUrl) : DEFAULT_TELEGRAM_BASE_URL;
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

function buildTelegramChatUrl(base: string, hash: string): string {
  const url = new URL(base);
  url.hash = hash;
  return url.toString();
}

function buildTelegramChatHashCandidates(chatId: string): string[] {
  const raw = chatId.trim();
  if (!raw) throw new Error("Cannot open Telegram: missing chat id");

  let normalized = raw;
  if (normalized.startsWith("https://web.telegram.org/")) {
    normalized = new URL(normalized).hash;
  }

  normalized = normalized.replace(/^#\/?/, "");
  if (!normalized) throw new Error("Cannot open Telegram: invalid chat id");

  const candidates: string[] = [];
  const add = (candidate: string): void => {
    const value = normalizeTelegramHash(candidate);
    if (value && !candidates.includes(value)) candidates.push(value);
  };

  add(normalized);

  // Numeric ids are already route-like in Telegram Web. Trying transformed
  // variants can navigate away from a chat that has just started opening.
  if (!/^-?\d+$/.test(normalized) && !normalized.startsWith("@")) {
    add(`@${normalized}`);
  }

  return candidates;
}

function normalizeTelegramHash(value: string): string {
  const trimmed = value.trim().replace(/^#\/?/, "");
  if (!trimmed) return "";
  if (trimmed.startsWith("@")) return trimmed;
  if (/^-?\d+$/.test(trimmed)) return trimmed;
  return `@${trimmed}`;
}

function isNumericTelegramHash(hash: string): boolean {
  return /^-?\d+$/.test(hash.trim().replace(/^#\/?/, ""));
}

function isFailedNavigation(result: unknown): boolean {
  return (
    typeof result === "object" &&
    result !== null &&
    "ok" in result &&
    (result as { ok?: unknown }).ok === false
  );
}

/**
 * Navigate `tabId` to `targetUrl` and ensure Telegram bootstraps fresh.
 *
 * `chrome.tabs.update({url})` only swaps the hash for same-origin/same-path URLs
 * — no reload, and TG's router doesn't react. We detect that case and follow up
 * with an explicit reload so the hash is re-parsed on bootstrap.
 */
async function forceReloadToUrl(
  tabId: number,
  currentUrl: string | undefined,
  targetUrl: string,
): Promise<void> {
  await chrome.tabs.update(tabId, { url: targetUrl });
  if (isHashOnlyChange(currentUrl, targetUrl)) {
    await chrome.tabs.reload(tabId);
  }
}

function isHashOnlyChange(currentUrl: string | undefined, nextUrl: string): boolean {
  if (!currentUrl) return false;
  try {
    const current = new URL(currentUrl);
    const next = new URL(nextUrl);
    return current.origin === next.origin && current.pathname === next.pathname;
  } catch {
    return false;
  }
}

const PENDING_NAV_KEY = "tgs:pending-nav";

async function setPendingNav(nav: {
  chatId: string;
  chatName: string | undefined;
  hash: string;
  hashCandidates: string[];
}): Promise<void> {
  await chrome.storage.local.set({
    [PENDING_NAV_KEY]: {
      chatId: nav.chatId,
      ...(nav.chatName !== undefined && { chatName: nav.chatName }),
      hash: nav.hash,
      hashCandidates: nav.hashCandidates,
      createdAt: Date.now(),
    },
  });
}
