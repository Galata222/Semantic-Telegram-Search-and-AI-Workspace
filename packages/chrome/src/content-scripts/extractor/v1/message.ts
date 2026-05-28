import type { ExtractorV1, ParsedMessage } from "../types.js";
import type { MessageType } from "@telegram-search/core";

/**
 * Versioned selector set for Telegram Web K (web.telegram.org/k).
 * Swap this module when TG changes DOM structure — core logic stays untouched.
 *
 * TG Web uses React-generated classnames that can change on deploy.
 * We use data-* attributes and structural selectors where possible for stability.
 */

const BUBBLE = [".bubble", ".message", "[data-peer-id]"].join(", ");
const TEXT = [
  ".message-content .text-content",
  ".message-content .translatable-message",
  ".message-content .message",
  ".bubble-content .text-content",
].join(", ");
const TIMESTAMP = [".time-inner", ".message-time", ".time"].join(", ");
const PEER_TITLE = [
  ".chat-info .peer-title",
  ".top .peer-title",
  "#column-center .info .peer-title",
  ".sidebar-header .peer-title",
].join(", ");
const PHOTO_THUMB = ".media-photo, .attachment-photo, img.thumbnail";
const DOC_NAME = ".document-name, .document-message .name";

export const v1Extractor: ExtractorV1 = {
  extractVisible(root: Element): ParsedMessage[] {
    const ctx = this.extractChatContext();
    if (!ctx) return [];

    const seen = new Set<string>();
    const results: ParsedMessage[] = [];

    for (const bubble of root.querySelectorAll(BUBBLE)) {
      const textEl = bubble.querySelector(TEXT);
      if (!textEl && !bubble.querySelector(PHOTO_THUMB) && !bubble.querySelector(DOC_NAME)) {
        continue;
      }

      const text = (textEl?.textContent ?? "").trim();
      const timestamp = parseTimestamp(bubble);
      const msgType = detectType(bubble);
      const links = extractLinks(bubble);
      const attachments = extractAttachments(bubble);
      const senderId = extractSenderId(bubble);
      const senderName = extractSenderName(bubble);

      // Dedup within this extraction pass using text+timestamp fingerprint
      const fp = `${timestamp}:${text.slice(0, 40)}`;
      if (seen.has(fp)) continue;
      seen.add(fp);

      // Skip completely empty non-media messages
      if (text.length === 0 && attachments.length === 0 && links.length === 0) continue;

      results.push({
        chatId: ctx.chatId,
        chatName: ctx.chatName,
        ...(senderId !== undefined && { senderId }),
        ...(senderName !== undefined && { senderName }),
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

    const nameEl = document.querySelector(PEER_TITLE);
    const chatName = nameEl?.textContent?.trim() ?? chatId;
    return { chatId, chatName };
  },
};

// ── Helpers ─────────────────────────────────────────────────────────────────

function parseTimestamp(bubble: Element): number {
  const timeEl = bubble.querySelector(TIMESTAMP);
  if (!timeEl) return Date.now();

  // Prefer data-* attributes set by TG
  const ts = timeEl.getAttribute("data-timestamp") ?? timeEl.getAttribute("data-time");
  if (ts) {
    const n = Number(ts);
    // TG stores seconds; anything < 1e10 is seconds
    return n < 1e10 ? n * 1000 : n;
  }

  // Fall back to title attribute (e.g. "12:34")
  const title = timeEl.getAttribute("title") ?? "";
  const parsed = Date.parse(title);
  return isNaN(parsed) ? Date.now() : parsed;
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

function extractAttachments(bubble: Element) {
  const results: { name: string; mimeType: string; sizeBytes?: number }[] = [];

  const docName = bubble.querySelector(DOC_NAME);
  if (docName) {
    const name = docName.textContent?.trim() ?? "document";
    const ext = name.split(".").pop()?.toLowerCase() ?? "";
    const mimeType = EXT_MIME[ext] ?? "application/octet-stream";
    results.push({ name, mimeType });
  }

  const photos = bubble.querySelectorAll(PHOTO_THUMB);
  for (const _ of photos) {
    results.push({ name: "photo", mimeType: "image/jpeg" });
  }

  return results;
}

function extractSenderId(bubble: Element): string | undefined {
  return (
    bubble.getAttribute("data-peer-id") ??
    bubble.getAttribute("data-from-id") ??
    undefined
  );
}

function extractSenderName(bubble: Element): string | undefined {
  const el = bubble.querySelector(".peer-title, .sender-title, .name");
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
