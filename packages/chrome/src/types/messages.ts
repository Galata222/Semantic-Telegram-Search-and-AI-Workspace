import type { SearchOptions, CreateWorkspaceInput } from "@telegram-search/core";
import type { ParsedMessage } from "../content-scripts/extractor/types.js";
import type { Settings } from "../storage/settings-store.js";

export interface ChatInfo {
  readonly id: string;
  readonly name: string;
  readonly messageCount?: number;
  readonly latestTimestamp?: number;
}

export type ExtensionMessage =
  | { type: "INDEX_BATCH"; payload: { messages: ParsedMessage[] } }
  | { type: "SEARCH"; payload: SearchOptions }
  | { type: "LIST_WORKSPACES" }
  | { type: "CREATE_WORKSPACE"; payload: CreateWorkspaceInput }
  | { type: "UPDATE_WORKSPACE"; payload: { id: string } & Partial<CreateWorkspaceInput> }
  | { type: "DELETE_WORKSPACE"; payload: { id: string } }
  | { type: "ASSIGN_TO_WORKSPACE"; payload: { workspaceId: string; messageId: string } }
  | { type: "REMOVE_FROM_WORKSPACE"; payload: { workspaceId: string; messageId: string } }
  | { type: "PIN_ITEM"; payload: { workspaceId: string; messageId: string } }
  | { type: "UNPIN_ITEM"; payload: { workspaceId: string; messageId: string } }
  | { type: "MERGE_WORKSPACES"; payload: { sourceId: string; targetId: string } }
  | { type: "GET_WORKSPACE_MESSAGES"; payload: { workspaceId: string } }
  | { type: "SUGGEST_WORKSPACES"; payload: { messageId: string } }
  | { type: "IMPORT_EXPORT"; payload: { jsonData: string } }
  | { type: "CANCEL_IMPORT" }
  | { type: "IMPORT_PROGRESS_SUBSCRIBE" }
  | { type: "ASK_RAG"; payload: { question: string; filters?: SearchOptions["filters"]; limit?: number } }
  | { type: "GET_STATS" }
  | { type: "GET_CHAT_IDS" }
  | { type: "GET_CHATS" }
  | { type: "GET_SENDERS" }
  | { type: "DELETE_CHAT_INDEX"; payload: { chatId: string } }
  | { type: "DELETE_WORKSPACE_INDEX"; payload: { workspaceId: string } }
  | { type: "CLEAR_ALL_DATA" }
  | { type: "GET_SETTINGS" }
  | { type: "UPDATE_SETTINGS"; payload: Partial<Settings> }
  | { type: "EXPORT_INDEX" }
  | { type: "SUMMARIZE_CHAT"; payload: { chatId: string; hint?: string } }
  | { type: "SUMMARIZE_WORKSPACE"; payload: { workspaceId: string; hint?: string } }
  | { type: "SAVE_SUMMARY"; payload: { summary: import("@telegram-search/core").Summary } }
  | { type: "DELETE_SUMMARY"; payload: { id: string } }
  | { type: "LIST_SUMMARIES" }
  | { type: "GET_EMBEDDING_STATUS" }
  | { type: "BATTERY_UPDATED" }
  | { type: "GOOGLE_SIGN_IN" }
  | { type: "GOOGLE_SIGN_OUT" }
  | { type: "JUMP_TO_MESSAGE"; payload: { chatId: string; nativeId?: string; chatName?: string } }
  | { type: "GET_MESSAGE_CONTEXT"; payload: { messageId: string; before?: number; after?: number } }
  | { type: "START_DEEP_INDEX" }
  | { type: "STOP_DEEP_INDEX" }
  | { type: "GET_DEEP_INDEX_STATUS" }
  | { type: "DEEP_INDEX_PROGRESS"; payload: import("../content-scripts/deep-index.js").DeepIndexProgress }
  | { type: "GET_EXTRACTOR_HEALTH" }
  | { type: "EXTRACTOR_HEALTH"; payload: import("../content-scripts/health.js").ExtractorHealth };

export type ExtensionResponse<T = unknown> =
  | { ok: true; result: T }
  | { ok: false; error: string };
