import { v1Extractor } from "./extractor/v1/message.js";
import type { ParsedMessage } from "./extractor/types.js";
import { jumpToMessage, type JumpRequest } from "./jump.js";
import {
  getDeepIndexProgress,
  startDeepIndex,
  stopDeepIndex,
  type DeepIndexProgress,
} from "./deep-index.js";
import { probeExtractorHealth, type ExtractorHealth } from "./health.js";

const log = createContentLogger("observer");

type LogLevel = "debug" | "info" | "warn" | "error";

function createContentLogger(ns: string): Record<LogLevel, (...args: unknown[]) => void> {
  const prefix = `[tgs:${ns}]`;
  return {
    debug: (...args) => console.debug(prefix, ...args),
    info: (...args) => console.info(prefix, ...args),
    warn: (...args) => console.warn(prefix, ...args),
    error: (...args) => console.error(prefix, ...args),
  };
}

// Ordered by specificity — first match wins.
// document.body is the guaranteed fallback so we never give up.
const CHAT_ROOT_CANDIDATES = [
  // Telegram Web K (/k/)
  "#column-center .scrollable-y",
  "#column-center .scrollable",
  ".chat .scrollable-y",
  ".bubbles-inner",
  // Telegram Web A (/a/) — telegram-tt component class names
  ".MessageList",
  ".messages-layout",
  ".messages-container",
  // Shared — both clients render bubbles inside .bubbles
  ".bubbles",
  // Nuclear fallback — always present, less efficient but always works
  "body",
];

const CHAT_LIST_ROOT_CANDIDATES = [
  "#column-left",
  ".LeftColumn",
  ".left-column",
  ".sidebar-left",
  ".Sidebar",
  ".chat-list",
  ".ChatList",
].join(", ");

let observer: MutationObserver | null = null;
let activeRoot: Element | null = null;
let currentChatId: string | null = null;
let stopped = false;
let healthTimer: ReturnType<typeof setInterval> | null = null;

// Batching buffer — flush every 600 ms to avoid flooding the SW
const pending: ParsedMessage[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleSend(messages: ParsedMessage[]): void {
  if (stopped) return;
  pending.push(...messages);
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    if (stopped) return;
    const batch = pending.splice(0, pending.length);
    if (batch.length === 0) return;
    void sendBatch(batch);
  }, 600);
}

async function sendBatch(messages: ParsedMessage[], opts?: { force?: boolean }): Promise<void> {
  if (stopped) return;
  if (!hasLiveRuntime()) {
    stopObserver();
    return;
  }

  try {
    await chrome.runtime.sendMessage({
      type: "INDEX_BATCH",
      payload: { messages, ...(opts?.force ? { force: true } : {}) },
    });
  } catch (err) {
    if (isExtensionContextInvalidated(err)) {
      stopObserver();
      return;
    }
    log.warn("Could not reach SW:", err);
  }
}

async function sendDeepIndexBatch(messages: ParsedMessage[]): Promise<void> {
  return sendBatch(messages, { force: true });
}

const observerGlobal = globalThis as typeof globalThis & {
  __tgsTelegramObserverBooted?: boolean;
};

function stopObserver(): void {
  stopped = true;
  observerGlobal.__tgsTelegramObserverBooted = false;
  observer?.disconnect();
  observer = null;
  activeRoot = null;
  pending.splice(0, pending.length);
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (healthTimer) {
    clearInterval(healthTimer);
    healthTimer = null;
  }
  window.removeEventListener("hashchange", handleHashChange);
}

function hasLiveRuntime(): boolean {
  try {
    return Boolean(chrome.runtime?.id);
  } catch {
    return false;
  }
}

function isExtensionContextInvalidated(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /extension context invalidated/i.test(message);
}

function findRoot(): Element {
  for (const sel of CHAT_ROOT_CANDIDATES) {
    const el = document.querySelector(sel);
    if (el) {
      log.debug("Chat root found:", sel);
      return el;
    }
  }
  // Should never reach here since "body" is a candidate, but satisfy the type
  return document.body;
}

/** Walk up from a mutated node to find the nearest recognised chat root ancestor. */
function findAncestorRoot(el: Element): Element {
  // Try named candidates first (avoids scanning the whole body)
  for (const sel of CHAT_ROOT_CANDIDATES.slice(0, -1)) {
    const ancestor = el.closest(sel);
    if (ancestor) return ancestor;
  }
  // Fall back to the globally active root
  return activeRoot ?? document.body;
}

function startObserver(root: Element): void {
  if (stopped) return;
  if (observer) observer.disconnect();
  activeRoot = root;

  // Snapshot currently visible messages. While Telegram is still booting, the
  // fallback root is <body>; and during sidebar searches, left-pane results can
  // look like message lists. Wait for a real center chat root before indexing.
  const initial = isIndexableChatRoot(root) ? v1Extractor.extractVisible(root) : [];
  log.info(`Initial snapshot: ${initial.length} messages from`, root.className || root.tagName);
  if (initial.length > 0) scheduleSend(initial);

  observer = new MutationObserver((mutations) => {
    if (stopped) return;
    const newMessages: ParsedMessage[] = [];
    for (const mutation of mutations) {
      if (mutation.type !== "childList") continue;
      for (const node of mutation.addedNodes) {
        if (!v1Extractor.isMessageMutation(node)) continue;
        const el = node as Element;
        const ctx = v1Extractor.extractChatContext();
        if (!ctx) continue;
        // Scan from the nearest recognised ancestor, not a hard-coded selector
        const scanRoot = findAncestorRoot(el);
        if (!isIndexableChatRoot(scanRoot)) continue;
        const extracted = v1Extractor.extractVisible(scanRoot);
        newMessages.push(...extracted);
      }
    }
    if (newMessages.length > 0) scheduleSend(newMessages);
  });

  observer.observe(root, { childList: true, subtree: true });
  log.info("MutationObserver active on", root.className || root.tagName);
}

function isIndexableChatRoot(root: Element): boolean {
  return root !== document.body && !isInsideChatList(root);
}

function tryStart(attempts = 0): void {
  if (stopped) return;
  const root = findRoot();
  const ctx = v1Extractor.extractChatContext();
  currentChatId = ctx?.chatId ?? null;
  startObserver(root);

  // If we landed on body (no specific root found yet), keep upgrading to a
  // better root as the SPA finishes rendering — check every 2 s up to 20 s.
  if (root === document.body && attempts < 10) {
    setTimeout(() => {
      if (stopped) return;
      const betterRoot = findRoot();
      if (betterRoot !== document.body) {
        log.info("Upgrading root to", betterRoot.className);
        startObserver(betterRoot);
      } else {
        tryStart(attempts + 1);
      }
    }, 2000);
  }
}

// Re-attach when user navigates to a different chat
function handleHashChange(): void {
  if (stopped) return;
  const ctx = v1Extractor.extractChatContext();
  if (ctx?.chatId === currentChatId) return;
  currentChatId = ctx?.chatId ?? null;
  log.debug("Chat navigated →", currentChatId);
  setTimeout(() => {
    if (stopped) return;
    startObserver(findRoot());
  }, 800);
}

function bootTelegramObserver(): void {
  if (observerGlobal.__tgsTelegramObserverBooted) return;
  observerGlobal.__tgsTelegramObserverBooted = true;
  stopped = false;
  window.addEventListener("hashchange", handleHashChange);
  tryStart();
  startHealthReporter();
  chrome.runtime.onMessage.addListener(onTelegramMessage);
}

bootTelegramObserver();

function getExplicitChatListRoots(): Element[] {
  return Array.from(document.querySelectorAll(CHAT_LIST_ROOT_CANDIDATES));
}

function isInsideChatList(el: Element): boolean {
  return getExplicitChatListRoots().some((root) => root.contains(el));
}

function reportDeepProgress(progress: DeepIndexProgress): void {
  if (!hasLiveRuntime()) return;
  void chrome.runtime
    .sendMessage({ type: "DEEP_INDEX_PROGRESS", payload: progress })
    .catch(() => {});
}

function reportHealth(health: ExtractorHealth): void {
  if (!hasLiveRuntime()) return;
  void chrome.runtime
    .sendMessage({ type: "EXTRACTOR_HEALTH", payload: health })
    .catch(() => {});
}

function startHealthReporter(): void {
  const tick = (): void => {
    if (stopped || !hasLiveRuntime()) return;
    reportHealth(probeExtractorHealth());
  };
  tick();
  if (healthTimer) clearInterval(healthTimer);
  healthTimer = setInterval(tick, 10_000);
}

function onTelegramMessage(
  message: unknown,
  _sender: chrome.runtime.MessageSender,
  sendResponse: (response?: unknown) => void,
): boolean {
  if (!message || typeof message !== "object") return false;
  // A stopped script belongs to a previous extension load. Ignore it so a
  // freshly injected script can answer the same tab message.
  if (stopped || !hasLiveRuntime()) return false;
  const { type, payload } = message as { type?: string; payload?: unknown };

  if (type === "JUMP_TO_MESSAGE") {
    void jumpToMessage(payload as JumpRequest)
      .then((result) => sendResponse(result))
      .catch((err: unknown) =>
        sendResponse({ ok: false, reason: err instanceof Error ? err.message : String(err) }),
      );
    return true;
  }

  if (type === "START_DEEP_INDEX") {
    // Acknowledge immediately — deep index can run for minutes and would
    // otherwise hit the extension message port timeout.
    sendResponse({ accepted: true, ...getDeepIndexProgress() });
    void startDeepIndex(sendDeepIndexBatch, reportDeepProgress).catch((err: unknown) => {
      log.error("Deep index failed:", err);
      reportDeepProgress({
        status: "error",
        chatId: null,
        chatName: null,
        rounds: 0,
        batchesSent: 0,
        messagesSeen: 0,
        error: err instanceof Error ? err.message : String(err),
      });
    });
    return false;
  }

  if (type === "STOP_DEEP_INDEX") {
    sendResponse(stopDeepIndex());
    return false;
  }

  if (type === "GET_DEEP_INDEX_PROGRESS") {
    sendResponse(getDeepIndexProgress());
    return false;
  }

  if (type === "GET_EXTRACTOR_HEALTH") {
    const health = probeExtractorHealth();
    reportHealth(health);
    sendResponse(health);
    return false;
  }

  return false;
}
