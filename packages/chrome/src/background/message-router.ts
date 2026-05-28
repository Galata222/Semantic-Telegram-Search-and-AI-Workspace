import type { PlatformMessage } from "@telegram-search/core";
import { createLogger } from "@telegram-search/shared";

const log = createLogger("router");

type Handler = (
  payload: unknown,
  sender: chrome.runtime.MessageSender
) => Promise<unknown> | unknown;

const handlers = new Map<string, Handler>();

export function registerHandler(type: string, handler: Handler): void {
  handlers.set(type, handler);
}

chrome.runtime.onMessage.addListener(
  (message: PlatformMessage, sender, sendResponse) => {
    const handler = handlers.get(message.type);
    if (!handler) {
      log.warn("No handler for message type", message.type);
      sendResponse({ error: `Unknown message type: ${message.type}` });
      return false;
    }

    Promise.resolve(handler(message.payload, sender))
      .then((result) => sendResponse({ ok: true, result }))
      .catch((err: unknown) => {
        log.error("Handler error for", message.type, err);
        sendResponse({ ok: false, error: String(err) });
      });

    return true;
  }
);

export async function sendToContent(
  tabId: number,
  message: PlatformMessage
): Promise<unknown> {
  return chrome.tabs.sendMessage(tabId, message);
}
