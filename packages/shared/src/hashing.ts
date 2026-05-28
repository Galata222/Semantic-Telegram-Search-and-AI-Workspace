import { DEDUP_HASH_ALGO } from "./constants.js";

/**
 * Derives a stable, content-addressed ID for a message.
 * Combines chatId + messageId + timestamp so re-indexing the same
 * message always produces the same key.
 */
export async function stableMessageId(
  chatId: string,
  messageId: string,
  timestamp: number
): Promise<string> {
  const raw = `${chatId}:${messageId}:${timestamp}`;
  const bytes = new TextEncoder().encode(raw);
  const hashBuffer = await crypto.subtle.digest(DEDUP_HASH_ALGO, bytes);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function fastHash(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (Math.imul(31, hash) + input.charCodeAt(i)) | 0;
  }
  return hash >>> 0;
}
