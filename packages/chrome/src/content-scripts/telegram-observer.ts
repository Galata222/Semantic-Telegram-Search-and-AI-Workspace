import { v1Extractor } from "./extractor/v1/message.js";
import { createLogger } from "@telegram-search/shared";
import type { ParsedMessage } from "./extractor/types.js";

const log = createLogger("observer");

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

let observer: MutationObserver | null = null;
let activeRoot: Element | null = null;
let currentChatId: string | null = null;
let stopped = false;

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

async function sendBatch(messages: ParsedMessage[]): Promise<void> {
  if (stopped) return;
  if (!hasLiveRuntime()) {
    stopObserver();
    return;
  }

  try {
    await chrome.runtime.sendMessage({ type: "INDEX_BATCH", payload: { messages } });
  } catch (err) {
    if (isExtensionContextInvalidated(err)) {
      stopObserver();
      return;
    }
    log.warn("Could not reach SW:", err);
  }
}

function stopObserver(): void {
  stopped = true;
  observer?.disconnect();
  observer = null;
  activeRoot = null;
  pending.splice(0, pending.length);
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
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

  // Snapshot currently visible messages
  const initial = v1Extractor.extractVisible(root);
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
        const extracted = v1Extractor.extractVisible(scanRoot);
        newMessages.push(...extracted);
      }
    }
    if (newMessages.length > 0) scheduleSend(newMessages);
  });

  observer.observe(root, { childList: true, subtree: true });
  log.info("MutationObserver active on", root.className || root.tagName);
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

window.addEventListener("hashchange", handleHashChange);

// Handle navigation commands from the background (e.g. "Open in Telegram" from search results)
chrome.runtime.onMessage.addListener((message: { type: string; payload?: unknown }) => {
  if (message.type !== "NAVIGATE_TO_CHAT") return false;
  const { hash, chatName } = message.payload as { hash: string; chatName?: string };
  if (!hash) return false;

  // Set the hash within the page's JS context so the router picks up the hashchange event.
  // Works for K client (all IDs) and A client (username-based IDs like #@channelname).
  window.location.hash = hash;

  // Telegram Web A (/a/) is a React SPA that ignores hash changes for numeric peer IDs.
  // Fall back to finding the chat by name in the left panel and clicking it directly.
  const isAClient = window.location.pathname.startsWith('/a');
  if (isAClient && chatName) {
    setTimeout(() => {
      // telegram-tt renders chat rows as .ListItem-button elements in the left panel.
      // Each row contains the chat title in a .title or .peer-title descendant.
      const rows = document.querySelectorAll<HTMLElement>('.ListItem-button');
      for (const row of rows) {
        const titleEl = row.querySelector<HTMLElement>('.title, .fullName, .peer-title, h3');
        if (titleEl && titleEl.textContent?.trim().toLowerCase() === chatName.toLowerCase()) {
          row.click();
          return;
        }
      }
    }, 80);
  }

  return false;
});

tryStart();
