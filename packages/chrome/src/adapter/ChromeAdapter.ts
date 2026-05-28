import type { IPlatformAdapter, PlatformStorage, PlatformMessaging, PlatformMessage } from "@telegram-search/core";

const chromeStorage: PlatformStorage = {
  async get<T>(key: string): Promise<T | undefined> {
    const result = await chrome.storage.local.get(key);
    return result[key] as T | undefined;
  },

  async set<T>(key: string, value: T): Promise<void> {
    await chrome.storage.local.set({ [key]: value });
  },

  async remove(key: string): Promise<void> {
    await chrome.storage.local.remove(key);
  },

  async clear(): Promise<void> {
    await chrome.storage.local.clear();
  },
};

const chromeMessaging: PlatformMessaging = {
  async send(message: PlatformMessage): Promise<unknown> {
    return chrome.runtime.sendMessage(message);
  },

  onMessage(handler: (msg: PlatformMessage) => Promise<unknown> | unknown): () => void {
    const listener = (
      message: PlatformMessage,
      _sender: chrome.runtime.MessageSender,
      sendResponse: (response: unknown) => void
    ): boolean => {
      Promise.resolve(handler(message))
        .then(sendResponse)
        .catch((err: unknown) => sendResponse({ error: String(err) }));
      return true;
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  },
};

export const chromeAdapter: IPlatformAdapter = {
  storage: chromeStorage,
  messaging: chromeMessaging,
  platform: "chrome",
};
