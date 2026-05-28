import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { crx } from "@crxjs/vite-plugin";
import manifest from "./src/manifest.json";
import type { Plugin } from "vite";

/**
 * CRXJS beta.26 strips permissions and CSP entries it doesn't recognise.
 * This plugin runs after CRXJS in generateBundle and restores them.
 */
function patchCrxManifest(): Plugin {
  return {
    name: "patch-crx-manifest",
    apply: "build",
    enforce: "post",
    generateBundle(_, bundle) {
      const asset = bundle["manifest.json"];
      if (!asset || asset.type !== "asset") return;

      const m = JSON.parse(asset.source as string) as {
        permissions?: string[];
        content_security_policy?: Record<string, string>;
        [k: string]: unknown;
      };

      // Restore content_security_policy — needed for wasm-unsafe-eval in
      // extension HTML pages (sidepanel, popup). CRXJS strips this entirely.
      m.content_security_policy = {
        extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
      };

      asset.source = JSON.stringify(m, null, 2);
      // Only log once (Rollup may call generateBundle per output)
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    crx({ manifest }),
    patchCrxManifest(),
  ],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: true,
    // @xenova/transformers + ONNX runtime together ~800 KB — raise threshold
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      input: {
        // Offscreen document that hosts @xenova/transformers in a browser page
        // context. The service worker talks to it over a runtime Port.
        "src/offscreen/offscreen": "src/offscreen/offscreen.html",
      },
    },
  },
});
