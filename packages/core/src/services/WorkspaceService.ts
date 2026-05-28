import type {
  IWorkspaceService,
  CreateWorkspaceInput,
} from "../interfaces/WorkspaceService.js";
import type { IPlatformAdapter } from "../interfaces/PlatformAdapter.js";
import type { IStorageService } from "../interfaces/StorageService.js";
import type { Workspace } from "../models/Workspace.js";
import { fastHash } from "@telegram-search/shared";

const WS_LIST_KEY = "workspaces:list";
const wsKey = (id: string) => `workspace:${id}`;

/** Phase 2 — manual workspace CRUD, no AI clustering yet */
export class WorkspaceService implements IWorkspaceService {
  constructor(
    private readonly adapter: IPlatformAdapter,
    private readonly storage: IStorageService,
  ) {}

  async createWorkspace(input: CreateWorkspaceInput): Promise<Workspace> {
    const id = String(fastHash(`${input.name}:${Date.now()}`));
    const now = Date.now();
    const workspace: Workspace = {
      id,
      name: input.name,
      type: input.type,
      ...(input.description !== undefined && { description: input.description }),
      ...(input.color !== undefined && { color: input.color }),
      createdAt: now,
      updatedAt: now,
      pinnedMessageIds: [],
    };
    await this.adapter.storage.set(wsKey(id), workspace);
    const list = await this._getList();
    await this.adapter.storage.set(WS_LIST_KEY, [...list, id]);
    return workspace;
  }

  async updateWorkspace(id: string, patch: Partial<CreateWorkspaceInput>): Promise<Workspace> {
    const ws = await this.getWorkspace(id);
    if (!ws) throw new Error(`Workspace ${id} not found`);
    const updated: Workspace = { ...ws, ...patch, updatedAt: Date.now() };
    await this.adapter.storage.set(wsKey(id), updated);
    return updated;
  }

  async deleteWorkspace(id: string): Promise<void> {
    await this.adapter.storage.remove(wsKey(id));
    const list = await this._getList();
    await this.adapter.storage.set(
      WS_LIST_KEY,
      list.filter((i) => i !== id)
    );
  }

  async getWorkspace(id: string): Promise<Workspace | undefined> {
    return this.adapter.storage.get<Workspace>(wsKey(id));
  }

  async listWorkspaces(): Promise<Workspace[]> {
    const list = await this._getList();
    const workspaces = await Promise.all(list.map((id) => this.getWorkspace(id)));
    return workspaces.filter((w): w is Workspace => w !== undefined);
  }

  async assignItem(workspaceId: string, messageId: string): Promise<void> {
    const msg = await this.storage.getMessage(messageId);
    if (!msg) return;
    if (msg.workspaceIds.includes(workspaceId)) return;
    await this.storage.updateMessageWorkspaces(messageId, [...msg.workspaceIds, workspaceId]);
  }

  async removeItem(workspaceId: string, messageId: string): Promise<void> {
    const msg = await this.storage.getMessage(messageId);
    if (!msg) return;
    await this.storage.updateMessageWorkspaces(
      messageId,
      msg.workspaceIds.filter((id) => id !== workspaceId),
    );
  }

  async pinItem(workspaceId: string, messageId: string): Promise<void> {
    const ws = await this.getWorkspace(workspaceId);
    if (!ws) return;
    if (!ws.pinnedMessageIds.includes(messageId)) {
      await this.adapter.storage.set(wsKey(workspaceId), {
        ...ws,
        pinnedMessageIds: [...ws.pinnedMessageIds, messageId],
        updatedAt: Date.now(),
      });
    }
  }

  async unpinItem(workspaceId: string, messageId: string): Promise<void> {
    const ws = await this.getWorkspace(workspaceId);
    if (!ws) return;
    await this.adapter.storage.set(wsKey(workspaceId), {
      ...ws,
      pinnedMessageIds: ws.pinnedMessageIds.filter((id) => id !== messageId),
      updatedAt: Date.now(),
    });
  }

  async mergeWorkspaces(sourceId: string, targetId: string): Promise<Workspace> {
    const target = await this.getWorkspace(targetId);
    if (!target) throw new Error(`Target workspace ${targetId} not found`);
    await this.deleteWorkspace(sourceId);
    return target;
  }

  private async _getList(): Promise<string[]> {
    return (await this.adapter.storage.get<string[]>(WS_LIST_KEY)) ?? [];
  }
}
