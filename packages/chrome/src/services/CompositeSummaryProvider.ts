import type { SummaryProvider, SummarySource } from "@telegram-search/core";
import { createLogger } from "@telegram-search/shared";
import { getSettings } from "../storage/settings-store.js";
import { LocalExtractiveProvider } from "./LocalExtractiveProvider.js";
import { ClaudeSummaryProvider } from "./ClaudeSummaryProvider.js";
import { GeminiSummaryProvider } from "./GeminiSummaryProvider.js";

const log = createLogger("summary-provider");

/**
 * Picks the summarization backend per call based on live settings, so
 * toggling "Cloud features" or saving an API key takes effect immediately
 * without recreating SummaryService. Falls back to the local extractive
 * provider if the cloud call fails (bad key, offline, rate limit) so
 * summarization never hard-fails.
 */
export class CompositeSummaryProvider implements SummaryProvider {
  private readonly local = new LocalExtractiveProvider();
  private _source: SummarySource = "local";

  get source(): SummarySource {
    return this._source;
  }

  async summarize(
    messages: string[],
    hint?: string,
  ): Promise<{ text: string; actionItems: string[] }> {
    const settings = await getSettings();

    const cloud = cloudProviderFor(settings);
    if (cloud) {
      try {
        const result = await cloud.summarize(messages, hint);
        this._source = "cloud";
        return result;
      } catch (err) {
        log.warn("Cloud summarization failed, falling back to local extractive:", err);
      }
    }

    this._source = "local";
    return this.local.summarize(messages, hint);
  }
}

function cloudProviderFor(settings: Awaited<ReturnType<typeof getSettings>>): SummaryProvider | null {
  if (!settings.cloudEnabled) return null;
  if (settings.cloudProvider === "gemini") {
    const key = settings.geminiApiKey.trim();
    return key ? new GeminiSummaryProvider(key) : null;
  }
  const key = settings.claudeApiKey.trim();
  return key ? new ClaudeSummaryProvider(key) : null;
}
