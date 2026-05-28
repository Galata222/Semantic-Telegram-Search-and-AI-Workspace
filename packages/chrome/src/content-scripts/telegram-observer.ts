import { v1Extractor } from "./extractor/v1/message.js";
import { createLogger } from "@telegram-search/shared";
import type { ParsedMessage } from "./extractor/types.js";

const log = createLogger("observer");

const CHAT_ROOT_CANDIDATES = [
  "#column-center .scrollable-y",
  "#column-center .scrollable",
  ".chat .scrollable-y",
  ".bubbles-inner",
];

let observer: MutationObserver | null = null;
let currentChatId: string | null = null;

// Batching buffer — flush every 600 ms to avoid flooding the SW
const pending: ParsedMessage[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleSend(messages: ParsedMessage[]): void {
  pending.push(...messages);
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    const batch = pending.splice(0, pending.length);
    if (batch.length === 0) return;
    void sendBatch(batch);
  }, 600);
}

async function sendBatch(messages: ParsedMessage[]): Promise<void> {
  try {
    await chrome.runtime.sendMessage({ type: "INDEX_BATCH", payload: { messages } });
  } catch (err) {
    log.warn("Could not reach SW:", err);
  }
}

function findRoot(): Element | null {
  for (const sel of CHAT_ROOT_CANDIDATES) {
    const el = document.querySelector(sel);
    if (el) return el;
  }
  return null;
}

function startObserver(root: Element): void {
  if (observer) observer.disconnect();

  // Snapshot currently visible messages
  const initial = v1Extractor.extractVisible(root);
  if (initial.length > 0) scheduleSend(initial);

  observer = new MutationObserver((mutations) => {
    const newMessages: ParsedMessage[] = [];
    for (const mutation of mutations) {
      if (mutation.type !== "childList") continue;
      for (const node of mutation.addedNodes) {
        if (!v1Extractor.isMessageMutation(node)) continue;
        const el = node as Element;
        const ctx = v1Extractor.extractChatContext();
        if (!ctx) continue;
        const extracted = v1Extractor.extractVisible(el.closest(CHAT_ROOT_CANDIDATES[0] ?? "") ?? el);
        newMessages.push(...extracted);
      }
    }
    if (newMessages.length > 0) scheduleSend(newMessages);
  });

  observer.observe(root, { childList: true, subtree: true });
  log.info("MutationObserver active on", root.className);
}

function tryStart(attempts = 0): void {
  const root = findRoot();
  if (root) {
    const ctx = v1Extractor.extractChatContext();
    currentChatId = ctx?.chatId ?? null;
    startObserver(root);
    return;
  }
  if (attempts < 10) {
    setTimeout(() => tryStart(attempts + 1), 800 + attempts * 200);
  } else {
    log.warn("Could not find chat root after 10 attempts");
  }
}

// Re-attach when user navigates to a different chat
window.addEventListener("hashchange", () => {
  const ctx = v1Extractor.extractChatContext();
  if (ctx?.chatId === currentChatId) return;
  currentChatId = ctx?.chatId ?? null;
  log.debug("Chat navigated →", currentChatId);
  setTimeout(() => {
    const root = findRoot();
    if (root) startObserver(root);
  }, 500);
});

tryStart();
