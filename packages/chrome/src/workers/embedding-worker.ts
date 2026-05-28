/**
 * Dedicated Web Worker — runs the on-device embedding pipeline.
 *
 * Spawned by TransformersEmbeddingProvider from the extension service worker.
 * Unlike the service worker itself, a Dedicated Worker:
 *   • permits static ES module imports of large packages like @xenova/transformers
 *   • is recognised as a WorkerGlobalScope, so @xenova/transformers uses its
 *     worker-specific code paths (no window dependency)
 *   • can use WebAssembly (Chrome 114+ extension workers allow it implicitly)
 *
 * IMPORTANT: env flags must be set at module-evaluation time, before any
 * InferenceSession is created inside pipeline(). Setting them inside an
 * async function is too late because ONNX reads them at first instantiation.
 */
import { pipeline as createPipeline, env } from "@xenova/transformers";

env.useBrowserCache = true;
env.allowRemoteModels = true;
// Single-threaded WASM only — SharedArrayBuffer / blob worker scripts are not
// available in MV3 extension workers.
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.proxy = false;

// ── Pipeline singleton ────────────────────────────────────────────────────────

const MODEL_ID = "Xenova/all-MiniLM-L6-v2";
const MAX_CHARS = 2_000;

type EmbedFn = (text: string, opts: object) => Promise<{ data: Float32Array }>;

let _pipeline: EmbedFn | null = null;
let _loading = false;
let _ready = false;
let _initPromise: Promise<void> | null = null;

function startLoading(): Promise<void> {
  if (_initPromise) return _initPromise;
  _loading = true;
  _initPromise = (createPipeline("feature-extraction", MODEL_ID, { quantized: true }) as Promise<unknown>)
    .then((pipe) => {
      _pipeline = pipe as EmbedFn;
      _ready = true;
    })
    .catch((err: unknown) => {
      console.error("[embedding-worker] Model load failed:", err);
    })
    .finally(() => {
      _loading = false;
    });
  return _initPromise;
}

// ── Message handler ───────────────────────────────────────────────────────────

self.addEventListener("message", (event: MessageEvent<{ type: string; texts?: string[] }>) => {
  const { type, texts } = event.data;

  if (type === "EMBED_STATUS") {
    self.postMessage({ ok: true, ready: _ready, loading: _loading });
    return;
  }

  if (type === "EMBED_TEXTS" && texts) {
    void (async () => {
      try {
        await startLoading();
        if (!_pipeline) throw new Error("Pipeline not ready");

        const vectors: number[][] = [];
        for (const text of texts) {
          const out = await _pipeline(text.slice(0, MAX_CHARS), {
            pooling: "mean",
            normalize: true,
          });
          vectors.push(Array.from(out.data));
        }
        self.postMessage({ ok: true, vectors, ready: true, loading: false });
      } catch (err) {
        self.postMessage({ ok: false, error: String(err), ready: false, loading: false });
      }
    })();
  }
});

// Kick off model download as soon as the worker is spawned
void startLoading();
