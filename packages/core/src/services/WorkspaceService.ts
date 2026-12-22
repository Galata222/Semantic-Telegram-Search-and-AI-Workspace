import type {
  IWorkspaceService,
  CreateWorkspaceInput,
} from "../interfaces/WorkspaceService.js";
import type { IPlatformAdapter } from "../interfaces/PlatformAdapter.js";
import type { IStorageService } from "../interfaces/StorageService.js";
import type { Workspace } from "../models/Workspace.js";
import { cosineSimilarity } from "./similarity.js";
import { fastHash } from "@telegram-search/shared";

const WS_LIST_KEY = "workspaces:list";
const wsKey = (id: string) => `workspace:${id}`;
// A suggestion below this similarity isn't worth surfacing — cosine scores in
// the 0.2-0.3 range are typical noise between unrelated short messages.
const SUGGESTION_MIN_SCORE = 0.35;

/** Phase 2 — manual workspace CRUD. Suggestions are similarity-based (embeddings), not clustering. */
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

  async restoreWorkspace(workspace: Workspace): Promise<Workspace> {
    await this.adapter.storage.set(wsKey(workspace.id), workspace);
    const list = await this._getList();
    if (!list.includes(workspace.id)) {
      await this.adapter.storage.set(WS_LIST_KEY, [...list, workspace.id]);
    }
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
    if (sourceId === targetId) throw new Error("Cannot merge a workspace into itself");
    const [source, target] = await Promise.all([
      this.getWorkspace(sourceId),
      this.getWorkspace(targetId),
    ]);
    if (!source) throw new Error(`Source workspace ${sourceId} not found`);
    if (!target) throw new Error(`Target workspace ${targetId} not found`);

    // Re-point every message's workspace membership from source to target.
    const messages = await this.storage.getMessagesByWorkspaceId(sourceId);
    await Promise.all(
      messages.map((m) => {
        const nextIds = new Set(m.workspaceIds.filter((id) => id !== sourceId));
        nextIds.add(targetId);
        return this.storage.updateMessageWorkspaces(m.id, Array.from(nextIds));
      })
    );

    // Carry over pins (dedup — a message pinned in both keeps a single entry).
    const mergedPins = Array.from(new Set([...target.pinnedMessageIds, ...source.pinnedMessageIds]));
    const updatedTarget: Workspace = { ...target, pinnedMessageIds: mergedPins, updatedAt: Date.now() };
    await this.adapter.storage.set(wsKey(targetId), updatedTarget);

    await this.deleteWorkspace(sourceId);
    return updatedTarget;
  }

  /**
   * Suggest existing workspaces this message likely belongs in, ranked by how
   * similar its embedding is to messages already assigned to each workspace.
   * Purely similarity-based (reuses embeddings already computed for search) —
   * not clustering, and never creates or modifies anything on its own.
   */
  async suggestWorkspacesForMessage(
    messageId: string,
    limit = 3,
  ): Promise<{ workspace: Workspace; score: number }[]> {
    const target = await this.storage.getMessage(messageId);
    if (!target?.embedding?.length) return [];

    const workspaces = await this.listWorkspaces();
    const scored: { workspace: Workspace; score: number }[] = [];

    for (const ws of workspaces) {
      if (target.workspaceIds.includes(ws.id)) continue;

      const members = await this.storage.getMessagesByWorkspaceId(ws.id);
      let best = 0;
      for (const m of members) {
        if (m.id === messageId || !m.embedding?.length) continue;
        const score = cosineSimilarity(target.embedding, m.embedding);
        if (score > best) best = score;
      }

      if (best >= SUGGESTION_MIN_SCORE) scored.push({ workspace: ws, score: best });
    }

    return scored.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  private async _getList(): Promise<string[]> {
    return (await this.adapter.storage.get<string[]>(WS_LIST_KEY)) ?? [];
  }
}
