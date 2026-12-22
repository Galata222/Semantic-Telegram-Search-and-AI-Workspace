# ChatSearch

A privacy-first Chrome extension that turns your Telegram Web history into a searchable, AI-assisted personal knowledge base — entirely on your own device.

*Unofficial and not affiliated with, endorsed by, or sponsored by Telegram.*

## What it does

- **Semantic search** — find messages by meaning, not just exact keywords, across everything you've browsed
- **Progressive search intelligence** — three levels, so it stays fast on any device:
  - **Level 1** — instant BM25 keyword search, always available
  - **Level 2** — semantic reranking of top results using on-device embeddings
  - **Level 3** — full semantic search across your entire index
- **Live indexing** — messages are indexed incrementally as you browse Telegram Web, no export required
- **Historical import** — optionally import a full Telegram Desktop export for deep, long-term search
- **Workspaces** — organize messages, files, and links into topic-based collections with similarity-based suggestions
- **AI summaries** — generate summaries and action items for a chat or workspace, either fully on-device or via your own Gemini or Anthropic API key
- **Ask your messages** — RAG-style Q&A over top search hits (local extractive by default; cloud when opted in)
- **Google sign-in** — optional identity display in Settings (name/email/picture only); local search and summaries work without it
- **Many languages** — one index covers spaced scripts (including Latin, Cyrillic, Arabic, and Devanagari) and scripts usually written without spaces (Chinese, Japanese, Korean, Thai, Lao, Khmer, Burmese). Levels 2–3 use a multilingual embedding model so a query can match related messages in another language

## Privacy model

Local-first by default:
- All messages, indexes, and workspaces live in your browser's IndexedDB — there is no backend server
- Older data is moved into a locally AES-GCM-encrypted archive; the key never leaves your device
- The only two features that ever send data off-device are opt-in and off by default: cloud AI (summaries and Ask, using your own Gemini or Anthropic key) and Google sign-in (name/email/picture only; sign-in itself sends no message data)
- No Telegram credentials or session tokens are ever accessed

Full details: [docs/PRIVACY_POLICY.md](docs/PRIVACY_POLICY.md)

Product requirements and roadmap (gap analysis): [docs/SRS.md](docs/SRS.md)

## Architecture

A TypeScript monorepo with a platform-agnostic core and a Chrome MV3 adapter:

```
packages/
  shared/   # crypto, hashing, logging, shared constants
  core/     # domain models + services (search, indexing, workspaces, summaries, import)
  chrome/   # Chrome MV3 extension: service worker, content scripts, offscreen embedding
            # pipeline, React side-panel UI
```

- **Embeddings** run entirely on-device via a local multilingual ONNX model (`Xenova/paraphrase-multilingual-MiniLM-L12-v2`), with automatic WebGPU acceleration and a WASM fallback
- **Embedding batch size adapts to device capability** (CPU cores, memory, battery) so background indexing never competes with active search
- **Hot/cold storage tiers**: recent data in IndexedDB (Dexie), older data compressed and encrypted into a cold archive

## Development

```bash
npm install
npm run dev       # watch-build the extension
npm run build     # production build → packages/chrome/dist
npm run typecheck
npm run lint
npm run test
```

Load the built extension: `chrome://extensions` → enable Developer mode → **Load unpacked** → select `packages/chrome/dist`.

## Tech stack

TypeScript · React · Vite · Dexie (IndexedDB) · ONNX Runtime Web / Transformers.js · Chrome Extension MV3

## License

[MIT](LICENSE)

Store submission checklist: [docs/STORE_CHECKLIST.md](docs/STORE_CHECKLIST.md)
