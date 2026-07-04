import type { AiLevel } from "@telegram-search/shared";
import { AI_LEVELS } from "@telegram-search/shared";

export interface GoogleAccountInfo {
  email: string;
  name: string;
  picture?: string;
}

export interface Settings {
  aiLevel: AiLevel;
  indexingEnabled: boolean;
  cloudEnabled: boolean;
  /** User-supplied Anthropic API key, used only when cloudEnabled is true. Never synced. */
  claudeApiKey: string;
  indexingScope: "all" | "active-chats";
  retentionDays: number;
  onboardingComplete: boolean;
  /** Signed-in Google account, if any — enables backing up/restoring via Drive. */
  googleAccount: GoogleAccountInfo | null;
}

const SETTINGS_KEY = "tgs:settings";

const DEFAULT_SETTINGS: Settings = {
  aiLevel: AI_LEVELS.LEXICAL,
  indexingEnabled: true,
  cloudEnabled: false,
  claudeApiKey: "",
  indexingScope: "all",
  retentionDays: 90,
  onboardingComplete: false,
  googleAccount: null,
};

export async function getSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  const saved = stored[SETTINGS_KEY] as Partial<Settings> | undefined;
  return { ...DEFAULT_SETTINGS, ...saved };
}

export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const current = await getSettings();
  const next: Settings = { ...current, ...patch };
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}
