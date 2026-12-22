import { v1Extractor } from "./extractor/v1/message.js";

const HIGHLIGHT_CLASS = "tgs-jump-highlight";
const HIGHLIGHT_STYLE_ID = "tgs-jump-highlight-style";
const NAV_WAIT_MS = 8_000;
const POLL_MS = 250;

export interface JumpRequest {
  chatId: string;
  nativeId?: string;
}

export interface JumpResult {
  ok: boolean;
  reason?: string;
}

function ensureHighlightStyle(): void {
  if (document.getElementById(HIGHLIGHT_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = HIGHLIGHT_STYLE_ID;
  style.textContent = `
    .${HIGHLIGHT_CLASS} {
      outline: 2px solid #2AABEE !important;
      outline-offset: 2px;
      background: rgba(42, 171, 238, 0.18) !important;
      transition: background 0.3s ease;
    }
  `;
  document.documentElement.appendChild(style);
}

function hashForChatId(chatId: string): string {
  // Keep numeric peer ids as-is; usernames get an @ prefix to match TG Web K.
  if (/^-?\d+$/.test(chatId)) return `#${chatId}`;
  const bare = chatId.replace(/^@/, "");
  return `#@${bare}`;
}

function findBubble(nativeId: string): Element | null {
  return (
    document.querySelector(`[data-mid="${CSS.escape(nativeId)}"]`) ??
    document.querySelector(`[data-message-id="${CSS.escape(nativeId)}"]`)
  );
}

function highlight(el: Element): void {
  ensureHighlightStyle();
  document.querySelectorAll(`.${HIGHLIGHT_CLASS}`).forEach((n) => {
    n.classList.remove(HIGHLIGHT_CLASS);
  });
  el.classList.add(HIGHLIGHT_CLASS);
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  window.setTimeout(() => el.classList.remove(HIGHLIGHT_CLASS), 3_500);
}

async function waitForChat(chatId: string, timeoutMs: number): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const ctx = v1Extractor.extractChatContext();
    if (ctx?.chatId === chatId || ctx?.chatId === chatId.replace(/^@/, "")) {
      return true;
    }
    await sleep(POLL_MS);
  }
  return false;
}

async function waitForBubble(nativeId: string, timeoutMs: number): Promise<Element | null> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const el = findBubble(nativeId);
    if (el) return el;
    await sleep(POLL_MS);
  }
  return null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Navigate Telegram Web to the target chat (if needed) and scroll/highlight
 * the bubble when a native message id is available.
 */
export async function jumpToMessage(req: JumpRequest): Promise<JumpResult> {
  if (!req.chatId) return { ok: false, reason: "Missing chat id" };

  const ctx = v1Extractor.extractChatContext();
  const currentId = ctx?.chatId?.replace(/^@/, "");
  const targetId = req.chatId.replace(/^@/, "");

  if (currentId !== targetId) {
    window.location.hash = hashForChatId(req.chatId);
    const opened = await waitForChat(req.chatId, NAV_WAIT_MS);
    if (!opened) {
      return { ok: false, reason: "Could not open the target chat" };
    }
    // Give the SPA a beat to mount bubbles after hash navigation.
    await sleep(600);
  }

  if (!req.nativeId) {
    return {
      ok: true,
      reason: "Opened chat (message id unavailable — scroll manually)",
    };
  }

  let bubble = findBubble(req.nativeId);
  if (!bubble) {
    // Nudge the viewport toward history in case the message is above the fold.
    const root = document.querySelector(
      "#column-center .scrollable-y, #column-center .scrollable, .MessageList, .bubbles-inner, .bubbles",
    );
    if (root instanceof HTMLElement) {
      root.scrollTop = Math.max(0, root.scrollTop - 800);
    }
    bubble = await waitForBubble(req.nativeId, NAV_WAIT_MS);
  }

  if (!bubble) {
    return {
      ok: false,
      reason: "Message not currently loaded in Telegram — open the chat and scroll to load history",
    };
  }

  highlight(bubble);
  return { ok: true };
}
