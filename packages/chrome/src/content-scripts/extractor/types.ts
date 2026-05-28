import type { Message } from "@telegram-search/core";

/** A raw parse result before ID assignment and deduplication */
export type ParsedMessage = Omit<Message, "id" | "embedding" | "tokens">;

export interface ExtractorV1 {
  /** Extract all currently visible messages from the DOM */
  extractVisible(root: Element): ParsedMessage[];

  /** Determine if a mutated node contains new message data */
  isMessageMutation(node: Node): boolean;

  /** Extract chat identity from the current TG Web URL/header */
  extractChatContext(): { chatId: string; chatName: string } | null;
}
