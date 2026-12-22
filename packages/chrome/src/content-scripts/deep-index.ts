import { v1Extractor } from "./extractor/v1/message.js";
import type { ParsedMessage } from "./extractor/types.js";

const SCROLL_PAUSE_MS = 700;
const MAX_STAGNANT_ROUNDS = 6;
const MAX_ROUNDS = 200;

export type DeepIndexStatus = "idle" | "running" | "done" | "cancelled" | "error";

export interface DeepIndexProgress {
  status: DeepIndexStatus;
  chatId: string | null;
  chatName: string | null;
  rounds: number;
  batchesSent: number;
  messagesSeen: number;
  error?: string;
}

type SendBatch = (messages: ParsedMessage[]) => Promise<void>;
type ReportProgress = (progress: DeepIndexProgress) => void;

let abortController: AbortController | null = null;
let latest: DeepIndexProgress = {
  status: "idle",
  chatId: null,
  chatName: null,
  rounds: 0,
  batchesSent: 0,
  messagesSeen: 0,
};

export function getDeepIndexProgress(): DeepIndexProgress {
  return { ...latest };
}

export function stopDeepIndex(): DeepIndexProgress {
  abortController?.abort();
  abortController = null;
  if (latest.status === "running") {
    latest = { ...latest, status: "cancelled" };
  }
  return getDeepIndexProgress();
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const t = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(new DOMException("Aborted", "AbortError"));
      },
      { once: true },
    );
  });
}

function findScrollRoot(): HTMLElement | null {
  const candidates = [
    "#column-center .scrollable-y",
    "#column-center .scrollable",
    ".chat .scrollable-y",
    ".MessageList",
    ".messages-container",
    ".bubbles-inner",
    ".bubbles",
  ];
  for (const sel of candidates) {
    const el = document.querySelector(sel);
    if (el instanceof HTMLElement) return el;
  }
  return null;
}

function topFingerprint(root: Element): string {
  const bubbles = root.querySelectorAll(
    ".bubble[data-mid], .bubble, .Message, [data-message-id]",
  );
  const first = bubbles[0];
  if (!first) return "";
  return (
    first.getAttribute("data-mid") ??
    first.getAttribute("data-message-id") ??
    first.textContent?.slice(0, 40) ??
    ""
  );
}

/**
 * Scroll upward through Telegram history, extracting and forwarding batches
 * until cancelled, stagnant, or a hard round limit.
 */
export async function startDeepIndex(
  sendBatch: SendBatch,
  report: ReportProgress,
): Promise<DeepIndexProgress> {
  if (abortController) stopDeepIndex();

  const ctx = v1Extractor.extractChatContext();
  if (!ctx) {
    latest = {
      status: "error",
      chatId: null,
      chatName: null,
      rounds: 0,
      batchesSent: 0,
      messagesSeen: 0,
      error: "Open a chat in Telegram Web first",
    };
    report(getDeepIndexProgress());
    return getDeepIndexProgress();
  }

  const root = findScrollRoot();
  if (!root) {
    latest = {
      status: "error",
      chatId: ctx.chatId,
      chatName: ctx.chatName,
      rounds: 0,
      batchesSent: 0,
      messagesSeen: 0,
      error: "Could not find the chat scroll container",
    };
    report(getDeepIndexProgress());
    return getDeepIndexProgress();
  }

  abortController = new AbortController();
  const { signal } = abortController;

  latest = {
    status: "running",
    chatId: ctx.chatId,
    chatName: ctx.chatName,
    rounds: 0,
    batchesSent: 0,
    messagesSeen: 0,
  };
  report(getDeepIndexProgress());

  let stagnant = 0;
  let prevTop = topFingerprint(root);

  try {
    while (!signal.aborted && latest.rounds < MAX_ROUNDS && stagnant < MAX_STAGNANT_ROUNDS) {
      const extracted = v1Extractor.extractVisible(root);
      if (extracted.length > 0) {
        await sendBatch(extracted);
        latest = {
          ...latest,
          batchesSent: latest.batchesSent + 1,
          messagesSeen: latest.messagesSeen + extracted.length,
        };
      }

      // Scroll toward older history (top of the list).
      const before = root.scrollTop;
      root.scrollTop = Math.max(0, root.scrollTop - Math.max(root.clientHeight, 600));
      if (root.scrollTop === before && root.scrollTop <= 2) {
        // Already at top — nudge again after Telegram may inject older pages.
        root.scrollTop = 0;
      }

      latest = { ...latest, rounds: latest.rounds + 1 };
      report(getDeepIndexProgress());

      await sleep(SCROLL_PAUSE_MS, signal);

      const nextTop = topFingerprint(root);
      if (nextTop === prevTop) stagnant++;
      else {
        stagnant = 0;
        prevTop = nextTop;
      }
    }

    if (signal.aborted) {
      latest = { ...latest, status: "cancelled" };
    } else {
      latest = { ...latest, status: "done" };
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      latest = { ...latest, status: "cancelled" };
    } else {
      latest = {
        ...latest,
        status: "error",
        error: err instanceof Error ? err.message : String(err),
      };
    }
  } finally {
    abortController = null;
    report(getDeepIndexProgress());
  }

  return getDeepIndexProgress();
}
