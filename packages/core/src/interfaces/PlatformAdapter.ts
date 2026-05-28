/**
 * Adapter contract isolating platform-specific APIs (browser storage,
 * messaging, runtime) from the core engine (NFR-15).
 * Chrome, Firefox, Electron each provide their own implementation.
 */
export interface IPlatformAdapter {
  /** Persistent key-value store backed by the platform's storage API */
  readonly storage: PlatformStorage;

  /** Cross-context message bus (content script ↔ service worker) */
  readonly messaging: PlatformMessaging;

  /** Platform identity, used for capability checks */
  readonly platform: "chrome" | "firefox" | "electron" | "web";
}

export interface PlatformStorage {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  remove(key: string): Promise<void>;
  clear(): Promise<void>;
}

export interface PlatformMessage {
  readonly type: string;
  readonly payload?: unknown;
}

export interface PlatformMessaging {
  send(message: PlatformMessage): Promise<unknown>;
  onMessage(handler: (msg: PlatformMessage) => Promise<unknown> | unknown): () => void;
}
