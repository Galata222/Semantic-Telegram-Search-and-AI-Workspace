import type { Workspace, WorkspaceType } from "../models/Workspace.js";

export interface CreateWorkspaceInput {
  readonly name: string;
  readonly type: WorkspaceType;
  readonly description?: string;
  readonly color?: string;
}

export interface IWorkspaceService {
  createWorkspace(input: CreateWorkspaceInput): Promise<Workspace>;
  updateWorkspace(id: string, patch: Partial<CreateWorkspaceInput>): Promise<Workspace>;
  deleteWorkspace(id: string): Promise<void>;
  getWorkspace(id: string): Promise<Workspace | undefined>;
  listWorkspaces(): Promise<Workspace[]>;

  assignItem(workspaceId: string, messageId: string): Promise<void>;
  removeItem(workspaceId: string, messageId: string): Promise<void>;
  pinItem(workspaceId: string, messageId: string): Promise<void>;
  unpinItem(workspaceId: string, messageId: string): Promise<void>;

  mergeWorkspaces(sourceId: string, targetId: string): Promise<Workspace>;

  /** Re-store a previously-exported workspace verbatim, preserving its id so restored messages' workspaceIds still resolve. No-op on the id-list if already present. */
  restoreWorkspace(workspace: Workspace): Promise<void>;

  /** Similarity-based (embeddings) suggestions — not clustering, purely advisory. */
  suggestWorkspacesForMessage(
    messageId: string,
    limit?: number,
  ): Promise<{ workspace: Workspace; score: number }[]>;
}
