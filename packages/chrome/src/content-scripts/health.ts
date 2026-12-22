import { v1Extractor } from "./extractor/v1/message.js";

export interface ExtractorHealth {
  ok: boolean;
  reason: string;
  chatRootFound: boolean;
  chatContextFound: boolean;
  bubblesFound: number;
  checkedAt: number;
}

const CHAT_ROOT_CANDIDATES = [
  "#column-center .scrollable-y",
  "#column-center .scrollable",
  ".chat .scrollable-y",
  ".bubbles-inner",
  ".MessageList",
  ".messages-layout",
  ".messages-container",
  ".bubbles",
];

export function probeExtractorHealth(): ExtractorHealth {
  const checkedAt = Date.now();
  let chatRoot: Element | null = null;
  for (const sel of CHAT_ROOT_CANDIDATES) {
    const el = document.querySelector(sel);
    if (el) {
      chatRoot = el;
      break;
    }
  }

  const ctx = v1Extractor.extractChatContext();
  const bubblesFound = chatRoot
    ? chatRoot.querySelectorAll(
        ".bubble[data-mid], .bubble, .Message, [data-message-id]",
      ).length
    : 0;

  if (!chatRoot) {
    return {
      ok: false,
      reason: "Telegram chat layout not recognized",
      chatRootFound: false,
      chatContextFound: Boolean(ctx),
      bubblesFound: 0,
      checkedAt,
    };
  }

  // On the chat list with no open conversation, context may be null — that's OK.
  if (!ctx) {
    return {
      ok: true,
      reason: "No chat open — open a conversation to index",
      chatRootFound: true,
      chatContextFound: false,
      bubblesFound,
      checkedAt,
    };
  }

  if (bubblesFound === 0) {
    return {
      ok: false,
      reason: "Chat open but no message bubbles found — Telegram UI may have changed",
      chatRootFound: true,
      chatContextFound: true,
      bubblesFound: 0,
      checkedAt,
    };
  }

  return {
    ok: true,
    reason: "Extractor healthy",
    chatRootFound: true,
    chatContextFound: true,
    bubblesFound,
    checkedAt,
  };
}
