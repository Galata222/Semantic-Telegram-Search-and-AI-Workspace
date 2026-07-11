import type { ExtractorV1, ParsedMessage } from "../types.js";
import type { MessageType } from "@telegram-search/core";

/**
 * Versioned selector set covering both Telegram Web K (/k/) and Web A (/a/).
 * Both clients share .bubble / .bubbles-inner / .time[data-timestamp] but
 * differ in wrapper class names around text and the header peer title.
 *
 * We prefer data-* attributes over generated classnames for stability.
 */

// Web K: .bubble (lower-case), Web A (telegram-tt): .Message (capital M)
// Attribute fallbacks cover both: data-mid (K), data-message-id (A)
const BUBBLE = [
  ".bubble[data-mid]",
  ".bubble",
  ".Message",          // telegram-tt Web A component class
  ".message",          // generic lower-case fallback
  "[data-message-id]", // telegram-tt message ID attribute
  "[data-peer-id]",
].join(", ");

// /k/ wraps text in .message-content > .text-content
// /a/ (telegram-tt): .text-content is a direct child of the bubble with no wrapper
// Priority: most-specific compound selectors first, bare .text-content as /a/ catch-all
const TEXT = [
  ".message-content .text-content",
  ".message-content .translatable-message",
  ".message-content .message",
  ".bubble-content .text-content",
  ".bubble-content .translatable-message",
  // /a/ — .text-content appears without a scoping parent wrapper
  ".text-content",
].join(", ");

// .time-inner (/k/), .time (/a/ and /k/)  — both carry data-timestamp in seconds
const TIMESTAMP = [".time-inner", ".message-time", ".time"].join(", ");

// /k/ peer title lives in #column-center; /a/ uses .ChatInfo/MiddleHeader.
// Kept in sync with telegram-observer.ts's navigation-verification selectors —
// both identify "the currently open chat's title element" and must agree, or
// a mismatch here silently falls back to storing the raw chatId as chatName
// (see extractChatContext below), which then makes that message permanently
// unnavigable-to-by-name.
export const PEER_TITLE_CANDIDATES = [
  "#column-center .chat-info .peer-title",
  "#column-center .chat-info .title",
  "#column-center .chat-info [dir='auto']",
  "#column-center .info .peer-title",
  "#column-center .info .title",
  "#column-center .info [dir='auto']",
  "#column-center header .peer-title",
  "#column-center header .title",
  "#column-center header [dir='auto']",
  "#column-center .top .peer-title",
  "#column-center .top .title",
  ".chat .chat-info .peer-title",
  ".chat .chat-info .title",
  ".chat .chat-info [dir='auto']",
  ".chat .top .peer-title",
  ".chat .top .title",
  ".MiddleHeader .peer-title",
  ".MiddleHeader .title",
  ".MiddleHeader [dir='auto']",
  "[data-testid='MiddleHeader'] .peer-title",
  "[data-testid='MiddleHeader'] .title",
  "[data-testid='MiddleHeader'] [dir='auto']",
  ".ChatInfo .peer-title",
  ".ChatInfo .title",
  ".ChatInfo [dir='auto']",
];

// Both clients use .attachment for media; /a/ also uses .media-inner
const PHOTO_THUMB = ".media-photo, .attachment-photo, img.thumbnail, .media-inner img";
const DOC_NAME = ".document-name, .document-message .name, .document .document-name";

export const v1Extractor: ExtractorV1 = {
  extractVisible(root: Element): ParsedMessage[] {
    const ctx = this.extractChatContext();
    if (!ctx) return [];

    const seen = new Set<string>();
    const results: ParsedMessage[] = [];

    // Telegram only renders the sender name/avatar on the first bubble of a
    // consecutive run from the same person — later bubbles in the group carry
    // no name element at all, so we inherit the last one seen in DOM order.
    let lastSenderId: string | undefined;
    let lastSenderName: string | undefined;

    for (const bubble of root.querySelectorAll(BUBBLE)) {
      const textEl = bubble.querySelector(TEXT);
      if (!textEl && !bubble.querySelector(PHOTO_THUMB) && !bubble.querySelector(DOC_NAME)) {
        continue;
      }

      const text = textEl ? extractCleanText(textEl) : "";
      const nativeId = extractNativeId(bubble);
      const parsedTimestamp = parseTimestamp(bubble);

      // With neither a native id nor a real parsed timestamp, we have no
      // stable identity for this bubble — indexing it now would require a
      // Date.now() stand-in that mints a new id (and a duplicate row) on
      // every later re-extraction. Skip; a future mutation pass will pick it
      // up once the DOM has settled enough to expose one of the two.
      if (nativeId === undefined && parsedTimestamp === null) continue;
      const timestamp = parsedTimestamp ?? Date.now();

      const msgType = detectType(bubble);
      const links = extractLinks(bubble);
      const attachments = extractAttachments(bubble);

      const senderId = extractSenderId(bubble) ?? lastSenderId;
      const senderName = extractSenderName(bubble) ?? lastSenderName;
      lastSenderId = senderId;
      lastSenderName = senderName;

      // Dedup within this extraction pass — prefer the stable native id when
      // present, since text+timestamp fingerprints collide across groups.
      const fp = nativeId ?? `${timestamp}:${text.slice(0, 40)}`;
      if (seen.has(fp)) continue;
      seen.add(fp);

      // Skip completely empty non-media messages
      if (text.length === 0 && attachments.length === 0 && links.length === 0) continue;

      results.push({
        chatId: ctx.chatId,
        chatName: ctx.chatName,
        ...(senderId !== undefined && { senderId }),
        ...(senderName !== undefined && { senderName }),
        ...(nativeId !== undefined && { nativeId }),
        text,
        timestamp,
        type: msgType,
        attachments,
        links,
        workspaceIds: [],
      });
    }

    return results;
  },

  isMessageMutation(node: Node): boolean {
    if (node.nodeType !== Node.ELEMENT_NODE) return false;
    const el = node as Element;
    // Fast-path: node IS a message element (Web K: data-mid, Web A: .Message / data-message-id)
    if (el.matches?.(".bubble, .Message, [data-mid], [data-message-id]")) return true;
    // Slow-path: container that holds text or media children
    return (
      (el.matches?.("div, section") &&
        (el.querySelectorAll(TEXT).length > 0 ||
          el.querySelectorAll(PHOTO_THUMB).length > 0)) ??
      false
    );
  },

  extractChatContext(): { chatId: string; chatName: string } | null {
    // URL patterns: /k/#@username  or  /k/#-100chatid
    const hash = window.location.hash;
    const peerMatch = hash.match(/#\/?(?:@?([\w.-]+)|(-?\d+))/);
    const chatId = peerMatch?.[1] ?? peerMatch?.[2] ?? null;
    if (!chatId) return null;

    const nameEl = findFirstTextElement(PEER_TITLE_CANDIDATES);
    const chatName = nameEl?.textContent?.trim() ?? chatId;
    return { chatId, chatName };
  },
};

// ── Helpers ─────────────────────────────────────────────────────────────────

function findFirstTextElement(selectors: readonly string[]): HTMLElement | null {
  for (const selector of selectors) {
    const el = document.querySelector<HTMLElement>(selector);
    if (el?.textContent?.trim()) return el;
  }
  return null;
}

/**
 * Read text from a message element while stripping metadata injected by TG Web A.
 * TG Web A embeds <span class="MessageMeta"> (containing the time and reactions)
 * directly inside .text-content, so a raw textContent read would include "12:33".
 * We clone the node, remove metadata spans, then read the clean text.
 */
function extractCleanText(el: Element): string {
  const clone = el.cloneNode(true) as Element;
  clone.querySelectorAll(".MessageMeta, .message-time, .reactions").forEach((n) => n.remove());
  // Replace emoji <img alt="😅"> with their alt text so search works on emoji
  clone.querySelectorAll<HTMLImageElement>("img[alt]").forEach((img) => {
    img.replaceWith(img.alt);
  });
  return clone.textContent?.trim() ?? "";
}

/** Returns null when no reliable timestamp can be read — callers must not fall back to Date.now() themselves, since that mints a new value (and thus a new derived id) on every re-extraction of the same bubble. */
function parseTimestamp(bubble: Element): number | null {
  const timeEl = bubble.querySelector(TIMESTAMP);
  if (!timeEl) return null;

  // 1. Prefer data-* unix timestamp set by TG Web K
  const ts = timeEl.getAttribute("data-timestamp") ?? timeEl.getAttribute("data-time");
  if (ts) {
    const n = Number(ts);
    return n < 1e10 ? n * 1000 : n;
  }

  // 2. TG Web A: title attribute on .message-time holds the full localised date string
  //    e.g. "Jun 5, 2024, 12:33 AM" — reliable enough for a stable ID
  const titleSources = [
    timeEl.getAttribute("title"),
    // .MessageMeta parent may carry the title instead
    timeEl.closest(".MessageMeta")?.getAttribute("title"),
    timeEl.closest("[title]")?.getAttribute("title"),
  ];
  for (const t of titleSources) {
    if (t) {
      const parsed = Date.parse(t);
      if (!isNaN(parsed)) return parsed;
    }
  }

  // 3. Last resort: text content looks like "HH:MM" — unusable alone for a date
  return null;
}

function detectType(bubble: Element): MessageType {
  if (bubble.querySelector(PHOTO_THUMB)) return "photo";
  if (bubble.querySelector(".audio-element, .voice-message")) return "voice";
  if (bubble.querySelector(".video-element, .video-thumb")) return "video";
  if (bubble.querySelector(DOC_NAME)) return "document";
  return "text";
}

function extractLinks(bubble: Element): string[] {
  const anchors = bubble.querySelectorAll<HTMLAnchorElement>("a[href]");
  return Array.from(anchors)
    .map((a) => a.href)
    .filter((h) => h.startsWith("http"));
}

function extractAttachments(bubble: Element): { name: string; mimeType: string; sizeBytes?: number }[] {
  const results: { name: string; mimeType: string; sizeBytes?: number }[] = [];

  const docName = bubble.querySelector(DOC_NAME);
  if (docName) {
    const name = docName.textContent?.trim() ?? "document";
    const ext = name.split(".").pop()?.toLowerCase() ?? "";
    const mimeType = EXT_MIME[ext] ?? "application/octet-stream";
    results.push({ name, mimeType });
  }

  const photoCount = bubble.querySelectorAll(PHOTO_THUMB).length;
  for (let i = 0; i < photoCount; i++) {
    results.push({ name: "photo", mimeType: "image/jpeg" });
  }

  return results;
}

function extractNativeId(bubble: Element): string | undefined {
  return (
    bubble.getAttribute("data-mid") ??
    bubble.getAttribute("data-message-id") ??
    undefined
  );
}

function extractSenderId(bubble: Element): string | undefined {
  return (
    bubble.getAttribute("data-peer-id") ??
    bubble.getAttribute("data-from-id") ??
    undefined
  );
}

function extractSenderName(bubble: Element): string | undefined {
  // /k/ uses .peer-title; /a/ uses .message-title or .title inside the bubble
  const el = bubble.querySelector(
    ".peer-title, .sender-title, .message-title, .name.peer-title, .name"
  );
  return el?.textContent?.trim() || undefined;
}

const EXT_MIME: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  mp4: "video/mp4",
  mp3: "audio/mpeg",
  zip: "application/zip",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
