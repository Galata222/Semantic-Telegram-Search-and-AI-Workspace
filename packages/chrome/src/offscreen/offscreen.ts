/**
 * Offscreen document — runs in a normal web context where dynamic import()
 * and the ONNX runtime are fully supported.
 *
 * IMPORTANT: env flags that prevent blob-URL worker creation MUST be set at
 * module evaluation time (top-level), before pipeline() creates any ONNX
 * inference session. Setting them inside an async function is too late.
 */

// ── Static import so env is available immediately at module level ─────────────
import { pipeline as createPipeline, env } from "@huggingface/transformers";

/**
 * Chrome on Windows ignores WebGPU `powerPreference` and logs a console warning
 * that chrome://extensions Errors records. ONNX Runtime always includes that
 * key when it calls `requestAdapter()`, even if the value is unset, and Chrome
 * warns whenever the key is present. Strip it on Windows before the browser
 * sees the call. WebGPU itself stays enabled; the hint has no effect here.
 */
type RequestAdapter = (
  this: unknown,
  options?: Record<string, unknown>,
) => Promise<unknown>;

function withoutPowerPreference(
  options: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (options === undefined || !Object.prototype.hasOwnProperty.call(options, "powerPreference")) {
    return options;
  }
  const rest: Record<string, unknown> = { ...options };
  delete rest.powerPreference;
  return rest;
}

function suppressWindowsWebGpuPowerPreferenceWarning(): void {
  if (typeof navigator === "undefined" || !/Windows/i.test(navigator.userAgent)) return;

  const gpu = (navigator as Navigator & { gpu?: { requestAdapter?: RequestAdapter } }).gpu;
  if (!gpu || typeof gpu.requestAdapter !== "function") return;

  const prototype: unknown = Object.getPrototypeOf(gpu);
  const prototypeAdapter =
    prototype !== null &&
    typeof prototype === "object" &&
    "requestAdapter" in prototype &&
    typeof (prototype as { requestAdapter?: unknown }).requestAdapter === "function"
      ? (prototype as { requestAdapter: RequestAdapter })
      : null;
  const target = prototypeAdapter ?? gpu;
  const original = target.requestAdapter;
  if (typeof original !== "function") return;

  const wrapped: RequestAdapter = function (options) {
    return original.call(this, withoutPowerPreference(options));
  };

  try {
    Object.defineProperty(target, "requestAdapter", {
      configurable: true,
      writable: true,
      value: wrapped,
    });
  } catch {
    try {
      target.requestAdapter = wrapped;
    } catch {
      // Host object rejected the patch. The warning is harmless if it remains.
    }
  }
}

suppressWindowsWebGpuPowerPreferenceWarning();

// Transformers.js sets this to "high-performance" at import time. Leaving it
// set makes ONNX pass the ignored option through on every adapter request.
if (env.backends.onnx.webgpu && "powerPreference" in env.backends.onnx.webgpu) {
  delete (env.backends.onnx.webgpu as { powerPreference?: string }).powerPreference;
}

// Disable threading and proxy workers.
// Extension pages cannot use SharedArrayBuffer (requires COOP/COEP headers)
// and Chrome MV3 CSP blocks blob: worker scripts. Only applies to the WASM
// backend — the WebGPU execution provider path below is unaffected.
env.useBrowserCache = true;
env.allowRemoteModels = true;
if (env.backends.onnx.wasm) {
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.proxy = false;
  // onnxruntime-web defaults to fetching its .wasm/.mjs runtime files from a
  // jsdelivr CDN, which our CSP (script-src 'self') blocks outright. The
  // matching variant files are copied into dist/ort/ at build time (see
  // vite.config.ts) — point wasmPaths there instead.
  env.backends.onnx.wasm.wasmPaths = chrome.runtime.getURL("ort/");
}

const isWebGpuAvailable = typeof navigator !== "undefined" && "gpu" in navigator;

// ── Pipeline singleton ────────────────────────────────────────────────────────

const MODEL_ID = "Xenova/paraphrase-multilingual-MiniLM-L12-v2";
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
let _device: "webgpu" | "wasm" = "wasm";
const _ports = new Set<chrome.runtime.Port>();

function safePost(port: chrome.runtime.Port, message: object): void {
  try {
    port.postMessage(message);
  } catch (err) {
    console.warn("[offscreen] Could not post embedding response:", err);
  }
}

/**
 * Prefer WebGPU (real hardware acceleration via the ONNX WebGPU execution
 * provider) when available in this environment, falling back to the
 * single-threaded WASM backend otherwise or if WebGPU init fails at runtime
 * (e.g. blocked by a driver/flag issue on the user's machine).
 */
async function loadPipeline(): Promise<EmbedFn> {
  if (isWebGpuAvailable) {
    // Quantized weights keep the multilingual model download near 120 MB.
    // fp16 is the fallback when the GPU backend rejects the quantized graph.
    for (const dtype of ["q8", "fp16"] as const) {
      try {
        const pipe = await createPipeline("feature-extraction", MODEL_ID, {
          device: "webgpu",
          dtype,
        });
        _device = "webgpu";
        console.info(`[offscreen] Embedding model running on WebGPU (${dtype})`);
        return pipe as unknown as EmbedFn;
      } catch (err) {
        console.warn(`[offscreen] WebGPU pipeline init failed for ${dtype}:`, err);
      }
    }
  }

  const pipe = await createPipeline("feature-extraction", MODEL_ID, {
    device: "wasm",
    dtype: "q8",
  });
  _device = "wasm";
  return pipe as unknown as EmbedFn;
}

function startLoading(): Promise<void> {
  if (_initPromise) return _initPromise;
  _loading = true;
  _error = null;
  _initPromise = loadPipeline()
    .then((pipe) => {
      _pipeline = pipe;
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

  _ports.add(port);
  port.onDisconnect.addListener(() => {
    _ports.delete(port);
  });

  port.onMessage.addListener((message: EmbedMessage) => {
    if (message.type === "EMBED_STATUS") {
      safePost(port, {
        id: message.id,
        ok: _error === null,
        ready: _ready,
        loading: _loading,
        error: _error ?? undefined,
        device: _device,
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
          safePost(port, {
            id: message.id,
            ok: true,
            vectors,
            ready: true,
            loading: false,
            device: _device,
          });
        } catch (err) {
          const error = err instanceof Error ? err.message : String(err);
          safePost(port, {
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

// Start downloading the model as soon as the document opens
void startLoading().catch(() => {});
