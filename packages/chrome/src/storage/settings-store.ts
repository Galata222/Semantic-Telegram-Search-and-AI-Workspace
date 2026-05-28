import type { AiLevel } from "@telegram-search/shared";
import { AI_LEVELS } from "@telegram-search/shared";

export interface Settings {
  aiLevel: AiLevel;
  indexingEnabled: boolean;
  cloudEnabled: boolean;
  indexingScope: "all" | "active-chats";
  retentionDays: number;
  onboardingComplete: boolean;
}

const SETTINGS_KEY = "tgs:settings";

const DEFAULT_SETTINGS: Settings = {
  aiLevel: AI_LEVELS.LEXICAL,
  indexingEnabled: true,
  cloudEnabled: false,
  indexingScope: "all",
  retentionDays: 90,
  onboardingComplete: false,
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
