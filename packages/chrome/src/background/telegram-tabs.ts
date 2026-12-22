const TELEGRAM_URL_PATTERNS = [
  "https://web.telegram.org/*",
  "https://k.web.telegram.org/*",
];

const TAB_LOAD_TIMEOUT_MS = 10_000;

export async function findTelegramTabs(): Promise<chrome.tabs.Tab[]> {
  return chrome.tabs.query({ url: TELEGRAM_URL_PATTERNS });
}

export async function findActiveTelegramTab(): Promise<chrome.tabs.Tab | null> {
  const tabs = await orderedTelegramTabs();
  return tabs[0] ?? null;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isMissingReceiver(err: unknown): boolean {
  return /receiving end does not exist|could not establish connection|message port closed|extension context invalidated/i
    .test(errorMessage(err));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function orderedTelegramTabs(): Promise<chrome.tabs.Tab[]> {
  const tabs = (await findTelegramTabs()).filter((tab) => tab.id !== undefined);
  let focusedWindowId: number | undefined;
  try {
    focusedWindowId = (await chrome.windows.getLastFocused()).id;
  } catch {
    focusedWindowId = undefined;
  }

  const rank = (tab: chrome.tabs.Tab): number => {
    const inFocusedWindow = focusedWindowId !== undefined && tab.windowId === focusedWindowId;
    if (tab.active && inFocusedWindow) return 0;
    if (tab.active) return 1;
    if (inFocusedWindow) return 2;
    return 3;
  };

  return tabs.slice().sort((a, b) => rank(a) - rank(b));
}

async function waitForTabComplete(tabId: number): Promise<void> {
  const current = await chrome.tabs.get(tabId);
  if (current.status === "complete") return;

  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    }, TAB_LOAD_TIMEOUT_MS);

    function onUpdated(updatedId: number, info: chrome.tabs.TabChangeInfo): void {
      if (updatedId !== tabId || info.status !== "complete") return;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    }

    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

async function injectTelegramContentScript(tabId: number): Promise<void> {
  const files = chrome.runtime.getManifest().content_scripts?.[0]?.js;
  if (!files?.length) {
    throw new Error("Telegram content script is not registered in the extension manifest.");
  }
  await chrome.scripting.executeScript({
    target: { tabId },
    files,
  });
}

async function deliverToTab<T>(
  tab: chrome.tabs.Tab,
  message: { type: string; payload?: unknown },
): Promise<T> {
  const tabId = tab.id;
  if (tabId === undefined) {
    throw new Error("Telegram tab has no id.");
  }

  if (tab.discarded) {
    await chrome.tabs.reload(tabId);
  }
  await waitForTabComplete(tabId);

  try {
    return (await chrome.tabs.sendMessage(tabId, message)) as T;
  } catch (err) {
    if (!isMissingReceiver(err)) throw err;
  }

  // The tab is open, but Chrome dropped the content script — typical after an
  // extension reload, or when Telegram was already open before install.
  await injectTelegramContentScript(tabId);
  await sleep(50);

  try {
    return (await chrome.tabs.sendMessage(tabId, message)) as T;
  } catch (err) {
    if (!isMissingReceiver(err)) throw err;
    await sleep(200);
    return (await chrome.tabs.sendMessage(tabId, message)) as T;
  }
}

async function postToTelegramTab<T>(
  message: { type: string; payload?: unknown },
  opts: { focus: boolean },
): Promise<T> {
  const tabs = await orderedTelegramTabs();
  if (tabs.length === 0) {
    throw new Error("Open Telegram Web in a browser tab first.");
  }

  const failures: string[] = [];
  for (const tab of tabs) {
    if (tab.id === undefined) continue;

    if (opts.focus) {
      await chrome.tabs.update(tab.id, { active: true });
      if (tab.windowId !== undefined) {
        try {
          await chrome.windows.update(tab.windowId, { focused: true });
        } catch {
          // "windows" permission is optional; tab focus alone is enough in-window.
        }
      }
    }

    try {
      return await deliverToTab<T>(tab, message);
    } catch (err) {
      failures.push(errorMessage(err));
    }
  }

  if (failures.length > 0) {
    console.warn("[tgs:telegram-tabs] Could not deliver message:", failures);
  }
  throw new Error("Could not reach the Telegram page. Open web.telegram.org and try again.");
}

/** Focus the Telegram tab (and its window), then send a message to its content script. */
export async function sendToTelegramTab<T = unknown>(
  message: { type: string; payload?: unknown },
): Promise<T> {
  return postToTelegramTab(message, { focus: true });
}

/** Send without focusing — for status/health probes from the side panel. */
export async function sendToTelegramTabQuiet<T = unknown>(
  message: { type: string; payload?: unknown },
): Promise<T> {
  return postToTelegramTab(message, { focus: false });
}
