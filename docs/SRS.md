# Software Requirements Specification (Gap Analysis)

**Product:** ChatSearch  
**Form factor:** Chrome MV3 extension only  
**Document type:** Gap analysis vs current implementation + prioritized roadmap requirements  
**Version:** 0.1 (draft)  
**Status:** Current product baseline ≈ Chrome Web Store `0.1.2`  
**Last updated:** 2026-11-29

---

## 1. Purpose

Define what a **market-standard Chrome extension** in the Telegram Web search / personal-knowledge category must deliver, measure the current codebase against that bar, and produce a prioritized requirement backlog for MVP → v1.0.

This document is **not** a full IEEE SRS and does **not** expand scope beyond a Chrome extension (no Firefox/Edge ports, no sync backend, no companion desktop app).

---

## 2. Product vision (locked)

A privacy-first Chrome side-panel extension that turns Telegram Web browsing history (plus optional Desktop JSON import) into a local searchable knowledge base with progressive keyword → semantic search, workspaces, and optional AI summaries — without accessing Telegram credentials or operating a message-storage backend.

**Non-affiliation:** Unofficial; not affiliated with, endorsed by, or sponsored by Telegram.

---

## 3. Stakeholders and primary personas

| Stakeholder / persona | Goal |
|---|---|
| Power Telegram Web user | Find old messages by meaning across many chats faster than Telegram’s built-in search |
| Privacy-conscious professional | Keep message text on-device; understand every off-device path |
| Knowledge organizer | File messages into topic workspaces and summarize threads |
| Extension maintainer / reviewer | Clear permissions story, stable MV3 behavior, store compliance |

Out of scope for this SRS: team/org multi-user admin, Telegram Bot API products, hosted SaaS mirrors of chat history.

---

## 4. Competitive bar (Chrome-extension market)

Relevant reference products (category bar, not feature cloning):

| Product class | What “market standard” users expect |
|---|---|
| Local full-text TG Web extensions (e.g. TG Search Pro) | Explicit per-chat indexing, instant keyword search, **click result → jump to message**, 100% local, cancelable index |
| Semantic / RAG TG tools (self-host or export-based) | Embeddings, similarity ranking, filters, conversation context, summaries / Q&A |
| Chrome Web Store norms | Clear privacy policy, minimal permissions, reliable uninstall data wipe, polished UX, accessibility basics, support contact |

**Positioning target:** Match or beat local full-text extensions on **core retrieval UX**, keep our differentiators (live incremental index, L2/L3 on-device embeddings, workspaces, summaries), stay local-first.

---

## 5. Current capability inventory

### 5.1 Implemented (baseline)

| Area | Current state |
|---|---|
| Capture | Content script MutationObserver on Web K / Web A; batched `INDEX_BATCH` |
| Index | Stable IDs, BM25 tokens, IndexedFile materialization, dedup |
| Storage | Dexie hot store + AES-GCM cold archive; retention alarm |
| Search L1–L3 | BM25 → semantic rerank → full cosine; filters (chat, workspace, type, date) |
| Embeddings | Offscreen Transformers.js multilingual MiniLM; WebGPU → WASM; adaptive batching |
| Import | Telegram Desktop JSON export → indexer |
| Export | Local JSON export of messages + workspaces (embeddings stripped) |
| Workspaces | CRUD, assign/remove/pin, merge, embedding-based suggestions |
| Summaries | Local extractive + optional Anthropic (user key); chat / workspace |
| Auth | Google OAuth optional identity only (L2/L3 no longer gated) |
| UX shell | Side panel tabs: Search, Spaces, AI, Import, Settings; onboarding |
| Privacy docs | `docs/PRIVACY_POLICY.md` |

### 5.2 Partial / fragile

| Area | Gap nature |
|---|---|
| DOM extractor | Selector cascades; SPA root upgrades; chat-list false positives mitigated but brittle to Telegram UI changes |
| Live indexing depth | Only **visible** bubbles; no intentional deep history scroll/backfill |
| Embedding durability | Queue lives in SW memory; MV3 kill can interrupt progress (backfill re-queues on activate) |
| Google “Drive backup” | Settings comments / export format mention Drive; no implemented Drive sync in handlers |
| Tests | Core has some unit tests; Chrome package E2E is a placeholder |
| License | README: “Not yet specified” |

### 5.3 Missing vs market standard

| Expectation | Status |
|---|---|
| Click result → open/scroll to message in Telegram Web | **Missing** (details modal only) |
| Conversation context (±N messages) around a hit | **Missing** |
| Explicit “Index this chat” + progress + cancel | **Missing** (passive browse-only) |
| Multilingual / CJK-friendly tokenization | **Done** (NFKC, script-aware tokens, n-grams for unsegmented scripts) |
| Highlight query terms in results | **Missing / weak** |
| Keyboard-first search UX (arrows, Enter to jump) | **Partial** (basic a11y on cards) |
| Indexing / embedding progress always visible | **Partial** (settings embedding card; no global index meter) |
| Store listing polish (assets, support SLA, changelog) | **Outside code; incomplete product ops** |
| Semantic/RAG answer over results | **Out of MVP bar**; optional later |

---

## 6. Gap matrix

Legend: **P0** ship-blocker for market-credible v1; **P1** expected parity; **P2** differentiator / polish; **P3** later.

| ID | Requirement | Priority | Current | Target acceptance |
|---|---|---|---|---|
| G-01 | Jump from search result to message in active Telegram Web tab | P0 | Done (Phase A) | Clicking a result focuses Telegram tab, opens chat, scrolls/highlights target bubble when `nativeId` known |
| G-02 | Show ±N message context for a selected result | P0 | Done (Phase A) | Detail view shows surrounding messages from same `chatId` ordered by time |
| G-03 | Explicit chat history indexing control | P0 | Done (Phase A) | User can start/stop indexing the open chat; progress (% or count) visible; stop is immediate |
| G-04 | Reliable live capture across Web K and Web A | P0 | Partial (health probe added) | ≥95% of visible text bubbles indexed with stable `nativeId` on supported clients; extractor versioned |
| G-05 | Remove Google sign-in as gate for on-device L2/L3 | P0 | Done (Phase A) | Local embeddings usable without Google; Google optional for identity-only features |
| G-06 | Search latency UX | P0 | Partial | Debounced search; L1 ≤200ms for ≤10k hot msgs on mid laptop; never freeze side panel |
| G-07 | Query-term highlighting in snippets | P1 | Done (Phase B) | Matched tokens visually highlighted in result preview |
| G-08 | Multilingual tokenization (at least CJK substring path) | P1 | Done | Non-Latin queries return useful L1 hits; L2/L3 use a multilingual embedding model |
| G-09 | Persistent embedding job state | P1 | Done (Phase B) | Pending embedding IDs survive SW restart; resume without full rescan thrash |
| G-10 | Global indexing / embedding status in UI | P1 | Done (Phase B) | StatusBar or header shows indexed count, pending embeds, errors |
| G-11 | Conversation filters: sender | P1 | Done (Phase B) | Filter results by sender when sender metadata present |
| G-12 | Export / import round-trip of extension backup | P1 | Done (Phase B) | Import own JSON export restores messages + workspaces idempotently |
| G-13 | Data deletion UX | P1 | Done-ish | Clear all / per-chat delete documented and confirmed; uninstall wipes |
| G-14 | Accessibility baseline | P1 | Done (Phase B, primary flows) | Focus order, labels, contrast; keyboard open/jump |
| G-15 | Automated tests for search + indexer + critical handlers | P1 | Done (Phase B unit); E2E still thin | Unit coverage for tokenize/BM25/dedup; smoke E2E for search path |
| G-16 | Chrome Web Store compliance package | P1 | Done checklist (Phase B) | Privacy URL, screenshots, support email, permission justifications, versioned changelog |
| G-17 | Extractor self-test / health signal | P2 | Done (Phase A, pulled forward) | UI warns when Telegram DOM not recognized |
| G-18 | Cancelable Desktop JSON import | P2 | Done (Phase C) | User can abort large import safely |
| G-19 | Workspace suggestion UX polish | P2 | Done (Phase C) | One-click accept suggestion from result/detail |
| G-20 | Local RAG answer over top-k results | P3 | Done (Phase C) | Optional on-device or BYOK answer; not required for v1.0 |
| G-21 | Media / image semantic search | P3 | Deferred | Out of Chrome-only v1 scope |
| G-22 | Google Drive encrypted backup | P3 | Claims scrubbed (Phase B); feature deferred | Explicitly defer or remove marketing mentions until implemented |

---

## 7. Functional requirements (roadmap backlog)

Requirements below are the actionable SRS backlog derived from the gap matrix. IDs map to gaps.

### 7.1 Capture and indexing

**FR-IDX-1 (G-04)** The system shall extract visible messages from Telegram Web K and Web A using a versioned extractor (`v1` today) and shall not index chat-list preview rows.

**FR-IDX-2 (G-04)** Each indexed message shall prefer Telegram `nativeId` for identity; messages lacking both `nativeId` and a reliable timestamp shall not be persisted.

**FR-IDX-3 (G-03)** The system shall provide an explicit “Index open chat” action that requests deeper history from the content script (controlled scroll / progressive load) until stopped, chat top reached, or a configured limit.

**FR-IDX-4 (G-03)** Indexing operations shall expose start, progress, and cancel to the side panel.

**FR-IDX-5** Live indexing shall remain toggleable and scopable (`all` | `active-chats`) as today.

**FR-IDX-6 (G-17)** If no supported chat root / bubble selectors match for >N seconds on a Telegram Web page, the UI shall show a “Telegram layout not recognized” health warning.

### 7.2 Search and retrieval

**FR-SRCH-1** Level 1 lexical search shall always work offline without models or accounts.

**FR-SRCH-2** Levels 2–3 shall use on-device embeddings when activated; cloud is never required for search.

**FR-SRCH-3 (G-05)** Activation of Levels 2–3 shall not require Google sign-in.

**FR-SRCH-4 (G-01)** Selecting a search result shall navigate the Telegram Web tab to the source message when possible (`chatId` + `nativeId`).

**FR-SRCH-5 (G-02)** The result detail view shall load surrounding messages from the local index for context.

**FR-SRCH-6 (G-07)** Result snippets shall highlight matched query terms for L1 hits.

**FR-SRCH-7** Existing filters (chat, workspace, message type, date range) shall remain; **FR-SRCH-8 (G-11)** adds optional sender filter.

**FR-SRCH-9 (G-08)** Tokenization shall include a path that supports CJK / non-space-delimited scripts for L1 (e.g. bigram or character n-gram), without regressing Latin BM25 quality. Stored tokens and embeddings shall be rebuilt when the tokenizer or embedding model changes.

### 7.3 Storage and data lifecycle

**FR-STOR-1** All message indexes remain in browser storage (hot IndexedDB + encrypted cold archive).

**FR-STOR-2** Retention and clear-all / delete-chat behaviors remain user-controlled.

**FR-STOR-3 (G-12)** Extension JSON export and re-import shall round-trip messages and workspaces without duplicating stable IDs.

**FR-STOR-4 (G-22)** Until Drive backup ships, product copy shall not claim Drive backup.

### 7.4 Embeddings and AI

**FR-AI-1 (G-09)** Embedding queue state shall persist across service-worker restarts.

**FR-AI-2 (G-10)** Users shall see pending embedding count and model ready/error state without digging only into Settings.

**FR-AI-3** Summaries remain local-extractive by default; Gemini and Anthropic BYOK remain opt-in.

**FR-AI-4 (G-20)** RAG Q&A is deferred to post-v1.0 unless explicitly pulled forward.

### 7.5 Workspaces

**FR-WS-1** Keep CRUD, assign, pin, merge, similarity suggestions.

**FR-WS-2 (G-19)** From a result, user can accept a top suggestion in one click.

### 7.6 Import / export

**FR-IMP-1** Desktop Telegram JSON import remains supported with progress events.

**FR-IMP-2 (G-18)** Large imports shall be cancelable without corrupting the index (partial commit OK if documented).

### 7.7 Settings, privacy, auth

**FR-SET-1** Google sign-in remains optional identity only; no message data to Google.

**FR-SET-2 (G-05)** Remove or reframe any UX that locks local semantic search behind Google.

**FR-SET-3** Permissions and privacy policy shall stay aligned with actual behavior.

### 7.8 Quality / release

**FR-QA-1 (G-15)** Automated tests cover IndexerService, SearchService (L1 at minimum), and message-id stability.

**FR-QA-2 (G-15)** At least one Playwright smoke path: load extension → index fixture → search → assert result.

**FR-REL-1 (G-16)** Store listing checklist: privacy policy URL, 3+ screenshots, support email, single-purpose description, changelog.

**FR-REL-2** SPDX license declared in repo.

---

## 8. Non-functional requirements

| ID | Category | Requirement |
|---|---|---|
| NFR-1 | Privacy | Default path keeps message text on-device; off-device paths opt-in and disclosed |
| NFR-2 | Performance | Side panel remains interactive during indexing/embedding; embedding batch adapts to device profile |
| NFR-3 | Reliability | SW restart must not permanently lose indexed messages; embedding backlog must recover |
| NFR-4 | Compatibility | Chrome stable (last 2 major versions); Telegram Web K and Web A |
| NFR-5 | Security | No Telegram session/token access; API keys only in `chrome.storage.local`; CSP remains lock-down + wasm |
| NFR-6 | Storage | Graceful behavior near quota (warn ≥90% as today; recommend archive/export/clear) |
| NFR-7 | Observability | Structured logs in extension pages; no third-party analytics in v1 |
| NFR-8 | Accessibility | WCAG 2.2 AA for side-panel primary flows (search, open result, settings toggles) |
| NFR-9 | Maintainability | Extractor versioned; DOM breaks isolated from core search package |

---

## 9. Constraints and assumptions

1. Chrome MV3 only; ephemeral service workers; offscreen document required for ONNX.
2. No first-party backend; no Telegram MTProto / Bot API integration in this product form.
3. Index completeness depends on what the user browses, imports, or explicitly deep-indexes — not a full account mirror.
4. Telegram UI changes can break selectors; mitigation is versioned extractors + health warning, not guarantees of permanent DOM stability.
5. WebGPU may be unavailable; WASM fallback must remain functional.
6. Host permissions limited to Telegram Web + opt-in Anthropic/Google endpoints.

---

## 10. Explicit non-goals (v1.0)

- Firefox / Edge / Safari ports  
- Cloud sync of the message index  
- Hosted multi-tenant search  
- Full media download archive / image vector search  
- Telegram Desktop native client integration  
- Replacing Telegram’s own real-time messaging  

---

## 11. Prioritized roadmap

### Phase A — Market-credible core (P0) → v0.2

Goal: users can **find and open** messages like competing local search extensions, without account gates on local AI search.

1. **Jump-to-message** (G-01 / FR-SRCH-4)  
2. **Result context pane** (G-02 / FR-SRCH-5)  
3. **Explicit index-open-chat + cancel + progress** (G-03 / FR-IDX-3–4)  
4. **Decouple L2/L3 from Google sign-in** (G-05 / FR-SRCH-3)  
5. **Extractor hardening + health warning** (G-04, G-17)

Exit criteria: From side panel search, user can jump into Telegram on a freshly indexed chat; L2 works signed-out; deep index of one open chat is user-controllable.

### Phase B — Parity and trust (P1) → v1.0

1. Snippet highlighting (G-07)  
2. CJK / multilingual L1 path (G-08)  
3. Persistent embedding queue (G-09) + global status (G-10)  
4. Sender filter (G-11)  
5. Backup round-trip (G-12); scrub Drive claims (G-22)  
6. A11y pass (G-14)  
7. Test + store package (G-15, G-16); declare license  

Exit criteria: Store-ready v1.0 that matches local-search UX expectations and documents privacy accurately.

### Phase C — Differentiation (P2–P3) → v1.x

1. Import cancel (G-18), workspace suggestion UX (G-19) — **done**  
2. Optional local/BYOK RAG answers (G-20) — **done**  
3. Optional encrypted Drive backup only if implemented end-to-end (G-22) — **still deferred**  
4. Media/image search remains deferred (G-21)

---

## 12. Traceability to codebase

| Concern | Primary locations |
|---|---|
| Capture | [`packages/chrome/src/content-scripts/telegram-observer.ts`](../packages/chrome/src/content-scripts/telegram-observer.ts), [`packages/chrome/src/content-scripts/extractor/v1/message.ts`](../packages/chrome/src/content-scripts/extractor/v1/message.ts) |
| Index / tokenize | [`packages/core/src/services/IndexerService.ts`](../packages/core/src/services/IndexerService.ts) |
| Search levels | [`packages/core/src/services/SearchService.ts`](../packages/core/src/services/SearchService.ts) |
| SW API surface | [`packages/chrome/src/background/handlers.ts`](../packages/chrome/src/background/handlers.ts) |
| Embeddings | [`packages/chrome/src/services/TransformersEmbeddingProvider.ts`](../packages/chrome/src/services/TransformersEmbeddingProvider.ts), [`packages/chrome/src/offscreen/offscreen.ts`](../packages/chrome/src/offscreen/offscreen.ts) |
| Storage | [`packages/chrome/src/storage/hot-store.ts`](../packages/chrome/src/storage/hot-store.ts), [`packages/chrome/src/storage/cold-archive.ts`](../packages/chrome/src/storage/cold-archive.ts) |
| UI | [`packages/chrome/src/popup/App.tsx`](../packages/chrome/src/popup/App.tsx), [`packages/chrome/src/popup/components/ResultList.tsx`](../packages/chrome/src/popup/components/ResultList.tsx) |
| Privacy | [`docs/PRIVACY_POLICY.md`](./PRIVACY_POLICY.md) |

---

## 13. Open product decisions (resolved for this draft)

| Decision | Resolution |
|---|---|
| Product form | Chrome extension only |
| SRS style | Gap analysis + prioritized roadmap |
| Auth vs local AI | Google must not gate on-device L2/L3 (G-05) |
| Deep history | User-triggered explicit index, not silent infinite scroll |
| Drive backup | Defer; remove claims until built |

---

## 14. Success metrics (v1.0)

| Metric | Target |
|---|---|
| Jump success rate (when `nativeId` present) | ≥90% on Web K and Web A test chats |
| Time-to-first-result (L1, warm index 10k msgs) | ≤200 ms p50 on reference laptop |
| Index open-chat cancel latency | ≤1 s to stop further scrolls |
| Privacy incidents (unexpected egress) | 0 |
| Store rejection for policy/permission mismatch | 0 |
| Critical automated test suite | Pass on CI for core package |

---

## 15. Document history

| Date | Change |
|---|---|
| 2026-11-29 | Initial gap-analysis SRS (Chrome-only, roadmap backlog) |
