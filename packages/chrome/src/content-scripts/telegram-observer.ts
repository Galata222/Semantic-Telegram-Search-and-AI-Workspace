import { v1Extractor, PEER_TITLE_CANDIDATES } from "./extractor/v1/message.js";
import type { ParsedMessage } from "./extractor/types.js";

const log = createContentLogger("observer");

type LogLevel = "debug" | "info" | "warn" | "error";

function createContentLogger(ns: string): Record<LogLevel, (...args: unknown[]) => void> {
  const prefix = `[tgs:${ns}]`;
  return {
    debug: (...args) => console.debug(prefix, ...args),
    info: (...args) => console.info(prefix, ...args),
    warn: (...args) => console.warn(prefix, ...args),
    error: (...args) => console.error(prefix, ...args),
  };
}

// Telegram Web's own bootstrap throws this (as an unhandled rejection in the
// page's own script, not ours) when we navigate straight to a chat id it has
// no valid access_hash for — typically a basic-group id that has since been
// migrated to a supergroup. We can't prevent it, but we can detect it so we
// fail fast instead of burning the full click/search retry budget.
let peerInvalidAt: number | null = null;

window.addEventListener("unhandledrejection", (event) => {
  if (!isPeerIdInvalid(event.reason)) return;
  peerInvalidAt = Date.now();
  log.warn("Telegram rejected the target chat (PEER_ID_INVALID) — it may have been migrated or is no longer accessible");
});

function isPeerIdInvalid(reason: unknown): boolean {
  if (!reason || typeof reason !== "object") return false;
  const r = reason as { type?: unknown; message?: unknown };
  return r.type === "PEER_ID_INVALID" || (typeof r.message === "string" && r.message.includes("PEER_ID_INVALID"));
}

// Ordered by specificity — first match wins.
// document.body is the guaranteed fallback so we never give up.
const CHAT_ROOT_CANDIDATES = [
  // Telegram Web K (/k/)
  "#column-center .scrollable-y",
  "#column-center .scrollable",
  ".chat .scrollable-y",
  ".bubbles-inner",
  // Telegram Web A (/a/) — telegram-tt component class names
  ".MessageList",
  ".messages-layout",
  ".messages-container",
  // Shared — both clients render bubbles inside .bubbles
  ".bubbles",
  // Nuclear fallback — always present, less efficient but always works
  "body",
];

// Shared with the extractor's PEER_TITLE — both identify "the currently open
// chat's title element" and must stay in sync (see message.ts for why).
const ACTIVE_CHAT_TITLE_CANDIDATES = PEER_TITLE_CANDIDATES.join(", ");

const ACTIVE_CHAT_HEADER_CANDIDATES = [
  "#column-center .chat-info",
  "#column-center header",
  ".chat-info",
  ".ChatInfo",
  ".MiddleHeader",
  "[data-testid='MiddleHeader']",
].join(", ");

const CHAT_LIST_ROOT_CANDIDATES = [
  "#column-left",
  ".LeftColumn",
  ".left-column",
  ".sidebar-left",
  ".Sidebar",
  ".chat-list",
  ".ChatList",
].join(", ");

const CHAT_ROW_CANDIDATES = [
  ".chatlist-chat",
  ".chat-item",
  ".ListItem-button",
  ".ListItem",
  ".chat-item-clickable",
  "[data-peer-id]",
  "a[href*='#']",
  "[role='listitem']",
  "[role='option']",
].join(", ");

const CHAT_ROW_TITLE_CANDIDATES = [
  ".peer-title",
  ".title",
  ".row-title",
  ".ListItem-title",
  ".fullName",
  ".user-title",
  ".dialog-title",
  ".info .name",
  ".name",
  "h3",
].join(", ");

const SEARCH_INPUT_CANDIDATES = [
  "#column-left input[type='search']",
  "#column-left input[type='text']",
  "#column-left [contenteditable='true']",
  ".LeftColumn input[type='search']",
  ".LeftColumn input[type='text']",
  ".LeftColumn [contenteditable='true']",
  "input[type='search']",
  "input[type='text']",
  "[contenteditable='true']",
].join(", ");

const HASH_NAVIGATION_SETTLE_MS = 1200;
const CLICK_NAVIGATION_SETTLE_MS = 650;
const SIDEBAR_SEARCH_SETTLE_MS = 900;

// Pending-nav: handed off through chrome.storage.local across a force-reload
// because TG Web restores its previous chat from its own storage on bootstrap
// and silently ignores our URL hash.
const PENDING_NAV_KEY = "tgs:pending-nav";
const PENDING_NAV_TTL_MS = 30_000;
const POST_RELOAD_INITIAL_WAIT_MS = 1500;
const POST_RELOAD_RETRY_INTERVAL_MS = 800;
const POST_RELOAD_MAX_ATTEMPTS = 10;

interface NavigationPayload {
  readonly chatId?: string;
  readonly hash?: string;
  readonly hashCandidates?: string[];
  readonly chatName?: string;
  readonly timestamp?: number;
}

interface NavigationResult {
  readonly ok: boolean;
  readonly method?: string;
  readonly hash?: string;
  readonly error?: string;
}

interface PendingNav {
  readonly chatId: string;
  readonly chatName?: string;
  readonly hash?: string;
  readonly hashCandidates?: string[];
  readonly createdAt: number;
}

let observer: MutationObserver | null = null;
let activeRoot: Element | null = null;
let currentChatId: string | null = null;
let stopped = false;

// Batching buffer — flush every 600 ms to avoid flooding the SW
const pending: ParsedMessage[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleSend(messages: ParsedMessage[]): void {
  if (stopped) return;
  pending.push(...messages);
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    if (stopped) return;
    const batch = pending.splice(0, pending.length);
    if (batch.length === 0) return;
    void sendBatch(batch);
  }, 600);
}

async function sendBatch(messages: ParsedMessage[]): Promise<void> {
  if (stopped) return;
  if (!hasLiveRuntime()) {
    stopObserver();
    return;
  }

  try {
    await chrome.runtime.sendMessage({ type: "INDEX_BATCH", payload: { messages } });
  } catch (err) {
    if (isExtensionContextInvalidated(err)) {
      stopObserver();
      return;
    }
    log.warn("Could not reach SW:", err);
  }
}

function stopObserver(): void {
  stopped = true;
  observer?.disconnect();
  observer = null;
  activeRoot = null;
  pending.splice(0, pending.length);
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  window.removeEventListener("hashchange", handleHashChange);
}

function hasLiveRuntime(): boolean {
  try {
    return Boolean(chrome.runtime?.id);
  } catch {
    return false;
  }
}

function isExtensionContextInvalidated(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /extension context invalidated/i.test(message);
}

function findRoot(): Element {
  for (const sel of CHAT_ROOT_CANDIDATES) {
    const el = document.querySelector(sel);
    if (el) {
      log.debug("Chat root found:", sel);
      return el;
    }
  }
  // Should never reach here since "body" is a candidate, but satisfy the type
  return document.body;
}

/** Walk up from a mutated node to find the nearest recognised chat root ancestor. */
function findAncestorRoot(el: Element): Element {
  // Try named candidates first (avoids scanning the whole body)
  for (const sel of CHAT_ROOT_CANDIDATES.slice(0, -1)) {
    const ancestor = el.closest(sel);
    if (ancestor) return ancestor;
  }
  // Fall back to the globally active root
  return activeRoot ?? document.body;
}

function startObserver(root: Element): void {
  if (stopped) return;
  if (observer) observer.disconnect();
  activeRoot = root;

  // Snapshot currently visible messages
  const initial = v1Extractor.extractVisible(root);
  log.info(`Initial snapshot: ${initial.length} messages from`, root.className || root.tagName);
  if (initial.length > 0) scheduleSend(initial);

  observer = new MutationObserver((mutations) => {
    if (stopped) return;
    const newMessages: ParsedMessage[] = [];
    for (const mutation of mutations) {
      if (mutation.type !== "childList") continue;
      for (const node of mutation.addedNodes) {
        if (!v1Extractor.isMessageMutation(node)) continue;
        const el = node as Element;
        const ctx = v1Extractor.extractChatContext();
        if (!ctx) continue;
        // Scan from the nearest recognised ancestor, not a hard-coded selector
        const scanRoot = findAncestorRoot(el);
        const extracted = v1Extractor.extractVisible(scanRoot);
        newMessages.push(...extracted);
      }
    }
    if (newMessages.length > 0) scheduleSend(newMessages);
  });

  observer.observe(root, { childList: true, subtree: true });
  log.info("MutationObserver active on", root.className || root.tagName);
}

function tryStart(attempts = 0): void {
  if (stopped) return;
  const root = findRoot();
  const ctx = v1Extractor.extractChatContext();
  currentChatId = ctx?.chatId ?? null;
  startObserver(root);

  // If we landed on body (no specific root found yet), keep upgrading to a
  // better root as the SPA finishes rendering — check every 2 s up to 20 s.
  if (root === document.body && attempts < 10) {
    setTimeout(() => {
      if (stopped) return;
      const betterRoot = findRoot();
      if (betterRoot !== document.body) {
        log.info("Upgrading root to", betterRoot.className);
        startObserver(betterRoot);
      } else {
        tryStart(attempts + 1);
      }
    }, 2000);
  }
}

// Re-attach when user navigates to a different chat
function handleHashChange(): void {
  if (stopped) return;
  const ctx = v1Extractor.extractChatContext();
  if (ctx?.chatId === currentChatId) return;
  currentChatId = ctx?.chatId ?? null;
  log.debug("Chat navigated →", currentChatId);
  setTimeout(() => {
    if (stopped) return;
    startObserver(findRoot());
  }, 800);
}

window.addEventListener("hashchange", handleHashChange);

// Handle navigation commands from the background (e.g. "Open in Telegram" from search results)
chrome.runtime.onMessage.addListener((
  message: { type: string; payload?: unknown },
  _sender: chrome.runtime.MessageSender,
  sendResponse: (response: NavigationResult) => void,
) => {
  if (message.type !== "NAVIGATE_TO_CHAT") return false;

  void navigateToChat(message.payload as NavigationPayload)
    .then(sendResponse)
    .catch((err: unknown) => {
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    });

  return true;
});

tryStart();
void consumePendingNav();

/**
 * After a force-reload the URL hash is set, but TG Web frequently restores its
 * previous chat from localStorage and ignores the hash. We stash the intent in
 * chrome.storage.local before the reload and pick it up here once the UI has
 * had time to settle, then click the chat row to actually switch chats.
 */
async function consumePendingNav(): Promise<void> {
  const stored = await chrome.storage.local.get(PENDING_NAV_KEY);
  const nav = stored[PENDING_NAV_KEY] as PendingNav | undefined;
  if (!nav) return;

  await chrome.storage.local.remove(PENDING_NAV_KEY);

  if (Date.now() - nav.createdAt > PENDING_NAV_TTL_MS) {
    log.debug("Pending nav expired, dropping", nav);
    return;
  }

  log.info("Resuming pending navigation after reload:", nav);

  await delay(POST_RELOAD_INITIAL_WAIT_MS);

  // No useful display name to click by — bail quietly instead of looping
  // 10 times only to warn. This happens for numeric peer ids whose chat
  // name fell back to the chatId at extraction time.
  if (!hasUsableChatName(nav)) {
    log.debug("Pending nav: no display name to click by, giving up quietly", nav);
    return;
  }

  const chatName = nav.chatName as string;
  for (let attempt = 0; attempt < POST_RELOAD_MAX_ATTEMPTS; attempt++) {
    if (currentChatMatches(chatName)) {
      log.info("Pending nav: chat is active");
      return;
    }

    if (clickVisibleChatByName(chatName)) {
      await delay(CLICK_NAVIGATION_SETTLE_MS);
      if (currentChatMatches(chatName)) {
        log.info("Pending nav: switched via visible chat row");
        return;
      }
    }

    if (shouldTrySidebarSearch(attempt)) {
      if (await searchAndClickChatByName(chatName)) {
        await delay(CLICK_NAVIGATION_SETTLE_MS);
        if (currentChatMatches(chatName)) {
          log.info("Pending nav: switched via sidebar search");
          return;
        }
      }
    }

    await delay(POST_RELOAD_RETRY_INTERVAL_MS);
  }

  if (peerInvalidAt !== null) {
    log.warn(
      `Pending nav: gave up after ${POST_RELOAD_MAX_ATTEMPTS} attempts — Telegram rejected this chat (PEER_ID_INVALID), it has likely been migrated or is no longer accessible`,
      JSON.stringify(nav),
    );
  } else {
    log.warn(`Pending nav: gave up after ${POST_RELOAD_MAX_ATTEMPTS} attempts`, JSON.stringify(nav));
  }
}

function hasUsableChatName(nav: PendingNav): boolean {
  const name = nav.chatName?.trim();
  if (!name) return false;
  // For numeric peers without a public title, the extractor stores chatId as
  // the name. That's not something we can ever match against chat-row text.
  if (name === nav.chatId.trim()) return false;
  return true;
}

async function navigateToChat(payload: NavigationPayload): Promise<NavigationResult> {
  const hashes = uniqueStrings([
    ...(payload.hashCandidates ?? []),
    ...(payload.hash ? [payload.hash] : []),
  ]);
  const primaryHash = hashes[0];
  const hasVerifiableChatName = Boolean(payload.chatName?.trim());

  // Short-circuit: already on the target chat.
  if (payload.chatName && currentChatMatches(payload.chatName)) {
    return { ok: true, method: "already-here" };
  }
  if (!hasVerifiableChatName && hashes.some((h) => currentHashMatches(h))) {
    return { ok: true, method: "already-here", ...(primaryHash !== undefined && { hash: primaryHash }) };
  }

  // Click-based strategies first — both Telegram Web K and Web A ignore programmatic
  // hashchange events after bootstrap, so simulating a user click on a chat row is
  // the only reliable in-page navigation.
  if (payload.chatName) {
    if (clickVisibleChatByName(payload.chatName)) {
      await delay(CLICK_NAVIGATION_SETTLE_MS);
      if (currentChatMatches(payload.chatName)) {
        return { ok: true, method: "visible-chat-row" };
      }
    }

    if (await searchAndClickChatByName(payload.chatName)) {
      await delay(CLICK_NAVIGATION_SETTLE_MS);
      if (currentChatMatches(payload.chatName)) {
        return { ok: true, method: "sidebar-search" };
      }
    }
  }

  // Last in-page attempt: programmatic hash. Usually a no-op against TG's router,
  // but harmless to try and occasionally works on Web K.
  let hashRejectedByTelegram = false;
  for (const hash of hashes) {
    peerInvalidAt = null;
    window.location.hash = hash;
    await delay(HASH_NAVIGATION_SETTLE_MS);

    if (payload.chatName ? currentChatMatches(payload.chatName) : currentHashMatches(hash)) {
      return { ok: true, method: "hash", hash };
    }
    if (peerInvalidAt !== null) hashRejectedByTelegram = true;
  }

  return {
    ok: false,
    method: "all-failed",
    ...(primaryHash !== undefined && { hash: primaryHash }),
    error: hashRejectedByTelegram
      ? "Telegram rejected this chat (PEER_ID_INVALID) — it may have been migrated or is no longer accessible"
      : "Telegram did not switch to the requested chat",
  };
}

function currentHashMatches(hash: string): boolean {
  return normalizeHash(window.location.hash) === normalizeHash(hash);
}

function currentChatMatches(chatName: string): boolean {
  const target = normalizeText(chatName);
  if (!target) return false;

  for (const el of document.querySelectorAll<HTMLElement>(ACTIVE_CHAT_TITLE_CANDIDATES)) {
    const current = normalizeText(el.textContent ?? "");
    if (isSameChatLabel(current, target)) return true;
  }

  for (const el of document.querySelectorAll<HTMLElement>(ACTIVE_CHAT_HEADER_CANDIDATES)) {
    const current = normalizeText(el.textContent ?? "");
    if (current.includes(target)) return true;
  }

  return false;
}

function clickVisibleChatByName(chatName: string): boolean {
  const target = normalizeText(chatName);
  if (!target) return false;

  for (const root of getChatListRoots()) {
    for (const row of root.querySelectorAll<HTMLElement>(CHAT_ROW_CANDIDATES)) {
      const title = getChatRowTitle(row);
      if (title && isSameChatLabel(normalizeText(title), target)) {
        clickTelegramElement(row);
        return true;
      }
    }
  }

  return false;
}

async function searchAndClickChatByName(chatName: string): Promise<boolean> {
  const input = findSidebarSearchInput();
  if (!input) {
    log.debug("Sidebar search: no usable search input found in the chat list");
    return false;
  }

  setSearchInputValue(input, chatName);
  const deadline = Date.now() + SIDEBAR_SEARCH_SETTLE_MS;
  do {
    if (clickVisibleChatByName(chatName)) return true;
    await delay(150);
  } while (Date.now() < deadline);

  return clickVisibleChatByName(chatName);
}

function shouldTrySidebarSearch(attempt: number): boolean {
  return attempt === 1 || attempt === 4 || attempt === 7;
}

function getChatListRoots(): Element[] {
  const roots = getExplicitChatListRoots();
  return roots.length > 0 ? roots : [document.body];
}

function getExplicitChatListRoots(): Element[] {
  return Array.from(document.querySelectorAll(CHAT_LIST_ROOT_CANDIDATES));
}

function getChatRowTitle(row: Element): string | null {
  const titleEl = row.querySelector<HTMLElement>(CHAT_ROW_TITLE_CANDIDATES);
  const text = titleEl?.textContent?.trim();
  if (text) return text;

  const aria = row.getAttribute("aria-label")?.trim();
  if (aria) return aria;

  return row.textContent?.trim() || null;
}

function findSidebarSearchInput(): HTMLElement | null {
  const candidates = Array.from(document.querySelectorAll<HTMLElement>(SEARCH_INPUT_CANDIDATES));
  return candidates.find(isUsableSearchInput) ?? null;
}

function isUsableSearchInput(el: HTMLElement): boolean {
  if (el instanceof HTMLInputElement) {
    const hint = `${el.placeholder} ${el.ariaLabel ?? ""} ${el.getAttribute("data-placeholder") ?? ""} ${el.title}`.toLowerCase();
    // The "search" hint text is only present in English — Telegram Web
    // localises placeholders, so fall back to structural position (the only
    // text input inside the chat list sidebar) for non-English UIs.
    return hint.includes("search") || el.type === "search" || isInsideChatList(el);
  }

  const hint = [
    el.getAttribute("placeholder"),
    el.getAttribute("aria-label"),
    el.getAttribute("data-placeholder"),
    el.getAttribute("title"),
  ].join(" ").toLowerCase();
  return el.isContentEditable && (hint.includes("search") || isInsideChatList(el));
}

function isInsideChatList(el: Element): boolean {
  return getExplicitChatListRoots().some((root) => root.contains(el));
}

function setSearchInputValue(el: HTMLElement, value: string): void {
  el.focus();

  if (el instanceof HTMLInputElement) {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    if (descriptor?.set) descriptor.set.call(el, value);
    else el.value = value;
  } else {
    setContentEditableValue(el, value);
  }

  el.dispatchEvent(new InputEvent("beforeinput", {
    bubbles: true,
    cancelable: true,
    inputType: "insertText",
    data: value,
  }));
  el.dispatchEvent(new InputEvent("input", {
    bubbles: true,
    cancelable: true,
    inputType: "insertText",
    data: value,
  }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: value[value.length - 1] ?? "" }));
}

function setContentEditableValue(el: HTMLElement, value: string): void {
  el.textContent = "";

  const selection = window.getSelection();
  if (selection) {
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  let inserted = false;
  try {
    inserted = document.execCommand("insertText", false, value);
  } catch {
    inserted = false;
  }

  if (!inserted || normalizeText(el.textContent ?? "") !== normalizeText(value)) {
    el.textContent = value;
  }
}

function clickTelegramElement(row: HTMLElement): void {
  const clickable = row.closest<HTMLElement>(
    "a, button, [role='button'], .chatlist-chat, .ListItem-button, .ListItem, .chat-item-clickable",
  ) ?? row;

  clickable.scrollIntoView({ block: "center", inline: "nearest" });
  clickable.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: 1 }));
  clickable.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  clickable.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, pointerId: 1 }));
  clickable.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
  clickable.click();
}

function normalizeHash(hash: string): string {
  return hash.trim().replace(/^#\/?/, "");
}

function normalizeText(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

function isSameChatLabel(value: string, target: string): boolean {
  return value === target || value.includes(target) || target.includes(value);
}

function uniqueStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    unique.push(trimmed);
  }
  return unique;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
