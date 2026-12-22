import type { AiLevel } from "@telegram-search/shared";
import { AI_LEVELS } from "@telegram-search/shared";

export interface GoogleAccountInfo {
  email: string;
  name: string;
  picture?: string;
}

export type CloudProvider = "gemini" | "anthropic";

export interface Settings {
  aiLevel: AiLevel;
  indexingEnabled: boolean;
  cloudEnabled: boolean;
  /** Which opt-in cloud model receives summaries and Ask requests. */
  cloudProvider: CloudProvider;
  /** User-supplied Anthropic API key, used only when cloud features use Anthropic. Never synced. */
  claudeApiKey: string;
  /** User-supplied Gemini API key, used only when cloud features use Gemini. Never synced. */
  geminiApiKey: string;
  indexingScope: "all" | "active-chats";
  retentionDays: number;
  onboardingComplete: boolean;
  /** Optional Google identity display only — does not gate local AI features. */
  googleAccount: GoogleAccountInfo | null;
}

export const SETTINGS_KEY = "tgs:settings";

const DEFAULT_SETTINGS: Settings = {
  aiLevel: AI_LEVELS.LEXICAL,
  indexingEnabled: true,
  cloudEnabled: false,
  cloudProvider: "gemini",
  claudeApiKey: "",
  geminiApiKey: "",
  indexingScope: "all",
  retentionDays: 90,
  onboardingComplete: false,
  googleAccount: null,
};

export function resolveSettings(saved?: Partial<Settings>): Settings {
  const next: Settings = { ...DEFAULT_SETTINGS, ...saved };
  // Settings saved before a provider existed should keep working with an Anthropic key.
  if (saved?.cloudProvider === undefined && (saved?.claudeApiKey ?? "").trim()) {
    next.cloudProvider = "anthropic";
  }
  return next;
}

export async function getSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  const saved = stored[SETTINGS_KEY] as Partial<Settings> | undefined;
  return resolveSettings(saved);
}

export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const current = await getSettings();
  const next: Settings = { ...current, ...patch };
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}
