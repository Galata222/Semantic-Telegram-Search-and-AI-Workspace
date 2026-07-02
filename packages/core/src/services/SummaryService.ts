import type { IStorageService } from "../interfaces/StorageService.js";

export type SummarySource = "local" | "cloud";

export interface Summary {
  readonly id: string;
  readonly chatId?: string;
  readonly workspaceId?: string;
  readonly text: string;
  readonly actionItems: string[];
  readonly generatedAt: number;
  readonly source: SummarySource;
  /** Focus prompt used to generate this summary, retained so it can be regenerated identically. */
  readonly hint?: string;
  /** True once the user has hand-edited the generated text. */
  readonly edited?: boolean;
}

export interface SummaryProvider {
  summarize(messages: string[], hint?: string): Promise<{ text: string; actionItems: string[] }>;
  readonly source: SummarySource;
}

/**
 * Phase 2+ — orchestrates AI summarization.
 * Concrete providers (local ONNX, Claude API) injected at runtime.
 * Users retain full control: summaries are never stored without explicit save.
 */
export class SummaryService {
  private readonly summaries = new Map<string, Summary>();

  constructor(
    private readonly storage: IStorageService,
    private readonly provider: SummaryProvider
  ) {}

  async summarizeChat(chatId: string, hint?: string): Promise<Summary> {
    const messages = await this.storage.getMessagesByChatId(chatId);
    const texts = messages.map((m) => `[${m.senderName ?? "?"}]: ${m.text}`);
    const { text, actionItems } = await this.provider.summarize(texts, hint);

    return {
      id: `${chatId}:${Date.now()}`,
      chatId,
      text,
      actionItems,
      generatedAt: Date.now(),
      source: this.provider.source,
      ...(hint !== undefined && { hint }),
    };
  }

  async summarizeWorkspace(workspaceId: string, hint?: string): Promise<Summary> {
    const messages = await this.storage.getMessagesByWorkspaceId(workspaceId);
    const texts = messages.map((m) => `[${m.senderName ?? "?"}]: ${m.text}`);
    const { text, actionItems } = await this.provider.summarize(texts, hint);

    return {
      id: `${workspaceId}:${Date.now()}`,
      workspaceId,
      text,
      actionItems,
      generatedAt: Date.now(),
      source: this.provider.source,
      ...(hint !== undefined && { hint }),
    };
  }

  saveSummary(summary: Summary): void {
    this.summaries.set(summary.id, summary);
  }

  deleteSummary(id: string): void {
    this.summaries.delete(id);
  }

  listSummaries(): Summary[] {
    return Array.from(this.summaries.values());
  }
}
