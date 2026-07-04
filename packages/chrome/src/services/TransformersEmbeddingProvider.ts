import type { EmbeddingProvider } from "@telegram-search/core";
import { createLogger } from "@telegram-search/shared";

const log = createLogger("embed-transformers");

const OFFSCREEN_PATH = "src/offscreen/offscreen.html";
const PORT_NAME = "tgs-embedding-offscreen";
const REQUEST_TIMEOUT_MS = 120_000;
const MAX_REQUEST_ATTEMPTS = 2;
const RETRY_DELAY_MS = 500;

let _ready = false;
let _loading = false;
let _error: string | null = null;
let _device: "webgpu" | "wasm" | null = null;
let _port: chrome.runtime.Port | null = null;
let _creatingOffscreen: Promise<void> | null = null;
let _nextRequestId = 1;

interface OffscreenRequest {
  id: number;
  type: "EMBED_STATUS" | "EMBED_TEXTS";
  texts?: string[];
}

interface OffscreenResponse {
  id?: number;
  ok: boolean;
  ready: boolean;
  loading: boolean;
  vectors?: number[][];
  error?: string;
  device?: "webgpu" | "wasm";
}

const _pending = new Map<
  number,
  {
    resolve: (r: OffscreenResponse) => void;
    reject: (e: Error) => void;
    timeout: ReturnType<typeof setTimeout>;
  }
>();

const _queue: {
  message: Omit<OffscreenRequest, "id">;
  resolve: (r: OffscreenResponse) => void;
  reject: (e: Error) => void;
}[] = [];
let _busy = false;

function updateState(response: OffscreenResponse): void {
  _ready = response.ready;
  _loading = response.loading;
  _error = response.error ?? null;
  if (response.device) _device = response.device;
}

function rejectPending(error: Error): void {
  for (const [, pending] of _pending) {
    clearTimeout(pending.timeout);
    pending.reject(error);
  }
  _pending.clear();
}

function asError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
}

function isTransientOffscreenError(err: unknown): boolean {
  return /disconnected|receiving end does not exist|message port closed|extension context invalidated/i
    .test(asError(err).message);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function ensureOffscreenDocument(): Promise<void> {
  const documentUrl = chrome.runtime.getURL(OFFSCREEN_PATH);
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [documentUrl],
  });

  if (contexts.length > 0) return;
  if (_creatingOffscreen) return _creatingOffscreen;

  _creatingOffscreen = chrome.offscreen
    .createDocument({
      url: OFFSCREEN_PATH,
      reasons: [chrome.offscreen.Reason.WORKERS],
      justification: "Run the local embedding model in an extension document with browser APIs.",
    })
    .catch((err: unknown) => {
      const message = String(err);
      // Another request may have won the race to create the single offscreen document.
      if (!message.includes("Only a single offscreen document")) {
        throw err;
      }
    })
    .finally(() => {
      _creatingOffscreen = null;
    });

  return _creatingOffscreen;
}

function ensurePort(): chrome.runtime.Port {
  if (_port) return _port;

  log.info("Connecting to embedding offscreen document");
  _port = chrome.runtime.connect({ name: PORT_NAME });
  _port.onMessage.addListener((response: OffscreenResponse) => {
    if (typeof response.id !== "number") return;

    const pending = _pending.get(response.id);
    if (!pending) return;

    clearTimeout(pending.timeout);
    _pending.delete(response.id);
    updateState(response);
    pending.resolve(response);
  });
  _port.onDisconnect.addListener(() => {
    const message = chrome.runtime.lastError?.message ?? "Embedding offscreen document disconnected";
    log.warn("Embedding offscreen port disconnected:", message);
    _port = null;
    _ready = false;
    _loading = false;
    _error = message;
    rejectPending(new Error(message));
  });

  return _port;
}

function sendRequest(message: Omit<OffscreenRequest, "id">): Promise<OffscreenResponse> {
  return new Promise((resolve, reject) => {
    const id = _nextRequestId++;
    const timeout = setTimeout(() => {
      _pending.delete(id);
      reject(new Error("Embedding offscreen response timeout (120 s)"));
    }, REQUEST_TIMEOUT_MS);

    _pending.set(id, { resolve, reject, timeout });

    try {
      ensurePort().postMessage({ ...message, id });
    } catch (err) {
      clearTimeout(timeout);
      _pending.delete(id);
      reject(asError(err));
    }
  });
}

async function sendRequestWithRetry(
  message: Omit<OffscreenRequest, "id">,
): Promise<OffscreenResponse> {
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= MAX_REQUEST_ATTEMPTS; attempt++) {
    try {
      await ensureOffscreenDocument();
      return await sendRequest(message);
    } catch (err) {
      const error = asError(err);
      lastError = error;

      if (!isTransientOffscreenError(error) || attempt === MAX_REQUEST_ATTEMPTS) {
        throw error;
      }

      log.warn(
        `Embedding offscreen request lost connection; retrying (${attempt}/${MAX_REQUEST_ATTEMPTS})`,
        error.message,
      );
      _port = null;
      _ready = false;
      _loading = true;
      await delay(RETRY_DELAY_MS);
    }
  }

  throw lastError ?? new Error("Embedding offscreen request failed");
}

function drainQueue(): void {
  if (_busy || _queue.length === 0) return;
  _busy = true;

  const item = _queue.shift()!;
  void (async () => {
    try {
      const response = await sendRequestWithRetry(item.message);
      item.resolve(response);
    } catch (err) {
      item.reject(asError(err));
    } finally {
      _busy = false;
      drainQueue();
    }
  })();
}

function sendToOffscreen(message: Omit<OffscreenRequest, "id">): Promise<OffscreenResponse> {
  return new Promise((resolve, reject) => {
    _queue.push({ message, resolve, reject });
    drainQueue();
  });
}

export class TransformersEmbeddingProvider implements EmbeddingProvider {
  get isReady(): boolean { return _ready; }
  get isLoading(): boolean { return _loading; }
  get loadError(): string | null { return _error; }
  /** Which ONNX execution provider the model actually loaded on, once known. */
  get device(): "webgpu" | "wasm" | null { return _device; }

  async warmup(): Promise<void> {
    _loading = true;
    _error = null;
    try {
      await ensureOffscreenDocument();
      await this._pollUntilReady();
    } catch (err) {
      _error = String(err);
      _loading = false;
      log.error("Warmup failed:", err);
    }
  }

  async embed(texts: string[]): Promise<number[][]> {
    const res = await sendToOffscreen({ type: "EMBED_TEXTS", texts });
    if (!res.ok) {
      _error = res.error ?? "Unknown embedding error";
      throw new Error(_error);
    }
    _error = null;
    return res.vectors ?? [];
  }

  private async _pollUntilReady(maxAttempts = 60): Promise<void> {
    for (let i = 0; i < maxAttempts; i++) {
      const status = await sendToOffscreen({ type: "EMBED_STATUS" });
      if (!status.ok) {
        throw new Error(status.error ?? "Embedding model failed to load");
      }
      if (status.ready) return;
      await new Promise<void>((resolve) => setTimeout(resolve, 2_000));
    }

    log.warn("Embedding model did not become ready within timeout");
    _loading = false;
  }
}
