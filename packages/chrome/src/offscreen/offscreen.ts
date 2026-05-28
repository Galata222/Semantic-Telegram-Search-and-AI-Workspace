/**
 * Offscreen document — runs in a normal web context where dynamic import()
 * and the ONNX runtime are fully supported.
 *
 * IMPORTANT: env flags that prevent blob-URL worker creation MUST be set at
 * module evaluation time (top-level), before pipeline() creates any ONNX
 * inference session. Setting them inside an async function is too late.
 */

// ── Static import so env is available immediately at module level ─────────────
import { pipeline as createPipeline, env } from "@xenova/transformers";

// Disable threading and proxy workers.
// Extension pages cannot use SharedArrayBuffer (requires COOP/COEP headers)
// and Chrome MV3 CSP blocks blob: worker scripts.
// These flags must be set BEFORE any InferenceSession is created.
env.useBrowserCache = true;
env.allowRemoteModels = true;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.proxy = false;

// ── Pipeline singleton ────────────────────────────────────────────────────────

const MODEL_ID = "Xenova/all-MiniLM-L6-v2";
const MAX_CHARS = 2_000;
const PORT_NAME = "tgs-embedding-offscreen";

type EmbedFn = (text: string, opts: object) => Promise<{ data: Float32Array }>;
type EmbedMessage =
  | { id: number; type: "EMBED_STATUS" }
  | { id: number; type: "EMBED_TEXTS"; texts: string[] };

let _pipeline: EmbedFn | null = null;
let _loading = false;
let _ready = false;
let _error: string | null = null;
let _initPromise: Promise<void> | null = null;

function startLoading(): Promise<void> {
  if (_initPromise) return _initPromise;
  _loading = true;
  _error = null;
  _initPromise = createPipeline("feature-extraction", MODEL_ID, { quantized: true })
    .then((pipe) => {
      _pipeline = pipe as unknown as EmbedFn;
      _ready = true;
    })
    .catch((err: unknown) => {
      _error = err instanceof Error ? err.message : String(err);
      _pipeline = null;
      _ready = false;
      _initPromise = null;
      console.error("[offscreen] Model load failed:", err);
      throw err;
    })
    .finally(() => {
      _loading = false;
    });
  return _initPromise;
}

// ── Message handlers ──────────────────────────────────────────────────────────

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PORT_NAME) return;

  port.onMessage.addListener((message: EmbedMessage) => {
    if (message.type === "EMBED_STATUS") {
      port.postMessage({
        id: message.id,
        ok: _error === null,
        ready: _ready,
        loading: _loading,
        error: _error ?? undefined,
      });
      return;
    }

    if (message.type === "EMBED_TEXTS") {
      void (async () => {
        try {
          await startLoading();
          if (!_pipeline) throw new Error("Pipeline not ready");

          const vectors: number[][] = [];
          for (const text of message.texts) {
            const out = await _pipeline(text.slice(0, MAX_CHARS), {
              pooling: "mean",
              normalize: true,
            });
            vectors.push(Array.from(out.data));
          }
          port.postMessage({
            id: message.id,
            ok: true,
            vectors,
            ready: true,
            loading: false,
          });
        } catch (err) {
          const error = err instanceof Error ? err.message : String(err);
          port.postMessage({
            id: message.id,
            ok: false,
            error,
            ready: false,
            loading: false,
          });
        }
      })();
    }
  });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "EMBED_STATUS") {
    sendResponse({
      ok: _error === null,
      ready: _ready,
      loading: _loading,
      error: _error ?? undefined,
    });
    return false;
  }

  if (message.type === "EMBED_TEXTS") {
    void (async () => {
      try {
        await startLoading();
        if (!_pipeline) throw new Error("Pipeline not ready");

        const vectors: number[][] = [];
        for (const text of message.texts as string[]) {
          const out = await _pipeline(text.slice(0, MAX_CHARS), {
            pooling: "mean",
            normalize: true,
          });
          vectors.push(Array.from(out.data));
        }
        sendResponse({ ok: true, vectors, ready: true, loading: false });
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        sendResponse({ ok: false, error, ready: false, loading: false });
      }
    })();
    return true; // keep channel open for async sendResponse
  }
});

// Start downloading the model as soon as the document opens
void startLoading().catch(() => {});
