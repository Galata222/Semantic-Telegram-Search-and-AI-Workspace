export type WorkspaceType =
  | "research"
  | "project"
  | "study-group"
  | "task"
  | "reference"
  | "collection";

export interface Workspace {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly type: WorkspaceType;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly pinnedMessageIds: string[];
  readonly color?: string;
}
