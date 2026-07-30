import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

import { loadGatewayConfig, type GatewayProjectConfigInput, type ResolvedGatewayConfig } from '../config/index.js';
import {
  importGatewaySkill,
  addGatewayAgentFromTemplate,
  listGatewaySkills,
  listGatewayAgentTemplates,
  resolveGatewayPrompt,
  resolveGatewaySkill,
  removeGatewayAgent,
  setGatewayMasterAgent,
  updateGatewayConfig,
  updateGatewayAgent,
  saveGatewayAgentPrompt,
  updateGatewaySkill,
  type GatewayDocument,
  type GatewayOverlayScope,
  type GatewayAgentUpdate,
  type GatewayAgentTemplateSummary,
  type GatewaySkillSummary,
} from '../documents/index.js';
import {
  GatewayRunController,
  GatewaySessionConflictError,
  type GatewayRunControllerResult,
} from '../orchestrator/index.js';
import type { ClaudeRunnerStreamEvent } from '../runner/index.js';
import { GatewaySqliteStore } from '../store/index.js';
import type {
  GatewayAgentEventRecord,
  GatewayFileChangeRecord,
  GatewayMessageRecord,
  GatewayRawEventRecord,
  GatewayRunRecord,
  GatewaySessionRecord,
} from '../store/types.js';
import type { OrchestrationEventRecord } from '../orchestration/index.js';

const MAX_PREVIEW_BYTES = 128 * 1024;

export type RuntimeRunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface RuntimeRunHandle {
  runId: string;
  sessionId: string;
  agent: string;
  status: RuntimeRunStatus;
}

export interface RuntimeSendMessageInput {
  prompt: string;
  sessionId?: string;
  agent?: string;
  trustProject?: boolean;
}

export interface RuntimeEvent {
  type: string;
  runId?: string;
  sessionId?: string;
  agent?: string;
  status?: RuntimeRunStatus;
  event?: ClaudeRunnerStreamEvent;
  fileChanges?: GatewayFileChangeRecord[];
  error?: string;
  code?: string;
  goalId?: string;
  orchestrationEvent?: OrchestrationEventRecord;
  createdAt: number;
}

export interface RuntimeEventFilter {
  runId?: string;
  sessionId?: string;
}

export type RuntimeEventListener = (event: RuntimeEvent) => void;
export type RuntimeUnsubscribe = () => void;

interface RuntimeSubscription {
  filter: RuntimeEventFilter;
  listener: RuntimeEventListener;
}

export class TestSpecRuntimeService {
  private config: ResolvedGatewayConfig;
  private readonly controller: GatewayRunController;
  private readonly store: GatewaySqliteStore;
  private readonly subscriptions = new Set<RuntimeSubscription>();
  private readonly activeHandles = new Map<string, RuntimeRunHandle>();
  private readonly requestedCancellations = new Set<string>();
  private closed = false;

  constructor(config: ResolvedGatewayConfig, controller = new GatewayRunController()) {
    this.config = config;
    this.controller = controller;
    this.store = new GatewaySqliteStore(path.join(config.server.dataDir, 'gateway.db'));
  }

  getEffectiveConfig(): ResolvedGatewayConfig {
    return this.config;
  }

  hasActiveRuns(): boolean {
    return this.activeHandles.size > 0;
  }

  replaceEffectiveConfig(config: ResolvedGatewayConfig): void {
    this.assertOpen();
    if (config.server.dataDir !== this.config.server.dataDir) {
      throw new Error('Changing server.dataDir requires rebuilding the runtime service.');
    }
    this.config = config;
  }

  updateConfig(patch: Partial<GatewayProjectConfigInput>): ResolvedGatewayConfig {
    this.assertOpen();
    this.config = updateGatewayConfig(this.config.projectRoot, patch);
    return this.config;
  }

  updateAgent(agentName: string, agent: GatewayAgentUpdate): ResolvedGatewayConfig {
    this.assertOpen();
    this.config = updateGatewayAgent(this.config, agentName, agent);
    return this.config;
  }

  setMasterAgent(agentName: string): ResolvedGatewayConfig {
    this.assertOpen();
    this.config = setGatewayMasterAgent(this.config, agentName);
    return this.config;
  }

  removeAgent(agentName: string): ResolvedGatewayConfig {
    this.assertOpen();
    this.config = removeGatewayAgent(this.config, agentName);
    return this.config;
  }

  listAgentTemplates(): GatewayAgentTemplateSummary[] {
    this.assertOpen();
    return listGatewayAgentTemplates(this.config);
  }

  addAgentFromTemplate(templateName: string, agentName?: string, makeMaster?: boolean): ResolvedGatewayConfig {
    this.assertOpen();
    this.config = addGatewayAgentFromTemplate(this.config, templateName, {
      agentName,
      makeMaster,
    });
    return this.config;
  }

  getSkill(skillId: string): GatewayDocument {
    this.assertOpen();
    return resolveGatewaySkill(this.config, skillId);
  }

  listSkills(): GatewaySkillSummary[] {
    this.assertOpen();
    return listGatewaySkills(this.config);
  }

  importSkill(sourcePath: string, skillId?: string): GatewayDocument {
    this.assertOpen();
    return importGatewaySkill(this.config, sourcePath, skillId);
  }

  updateSkill(skillId: string, content: string, scope: GatewayOverlayScope = 'project'): GatewayDocument {
    this.assertOpen();
    return updateGatewaySkill(this.config, skillId, content, scope);
  }

  getPrompt(promptId: string): GatewayDocument {
    this.assertOpen();
    return resolveGatewayPrompt(this.config, promptId);
  }

  updatePrompt(promptId: string, content: string, promptPath?: string): GatewayDocument {
    this.assertOpen();
    const result = saveGatewayAgentPrompt(this.config, promptId, content, { promptPath });
    this.config = result.config;
    return result.document;
  }

  sendMessage(input: RuntimeSendMessageInput): RuntimeRunHandle {
    this.assertOpen();
    const sessionId = input.sessionId ?? randomUUID();
    const runId = randomUUID();
    const agent = input.agent ?? this.config.masterAgent;
    if ([...this.activeHandles.values()].some((active) => active.sessionId === sessionId)) {
      throw new GatewaySessionConflictError(sessionId);
    }
    const handle: RuntimeRunHandle = {
      runId,
      sessionId,
      agent,
      status: 'queued',
    };
    this.activeHandles.set(runId, handle);

    this.emit({
      type: 'run.queued',
      runId,
      sessionId,
      agent,
      status: 'queued',
      createdAt: Date.now(),
    });

    void this.controller.run({
      projectRoot: this.config.projectRoot,
      prompt: input.prompt,
      runId,
      sessionId,
      agent,
      trustProject: input.trustProject,
      isCancelled: (candidateRunId) => this.requestedCancellations.has(candidateRunId),
      onStarted: (started) => {
        handle.status = 'running';
        this.activeHandles.set(runId, handle);
        this.emit({
          type: 'run.running',
          runId,
          sessionId,
          agent,
          status: 'running',
          createdAt: started.startedAt,
        });
      },
      onEvent: (event) => {
        this.emit({
          type: 'stream.event',
          runId,
          sessionId,
          agent,
          event,
          createdAt: event.createdAt,
        });
      },
      onFileChanges: (fileChanges) => {
        this.emit({
          type: 'run.file_changes',
          runId,
          sessionId,
          agent,
          fileChanges,
          createdAt: Date.now(),
        });
      },
    }).then((result) => {
      this.emitRunFinished(result);
    }).catch((error) => {
      const isConflict = error instanceof GatewaySessionConflictError;
      this.emit({
        type: isConflict ? 'run.conflict' : 'run.failed',
        runId,
        sessionId,
        agent,
        status: 'failed',
        error: (error as Error).message,
        code: isConflict ? 'session_conflict' : undefined,
        createdAt: Date.now(),
      });
    }).finally(() => {
      this.activeHandles.delete(runId);
      this.requestedCancellations.delete(runId);
    });

    return handle;
  }

  async cancelRun(runId: string): Promise<boolean> {
    this.assertOpen();
    const handle = this.activeHandles.get(runId);
    if (handle) {
      this.requestedCancellations.add(runId);
    }
    const cancelled = await this.controller.cancelRun(runId);
    if (cancelled || handle) {
      const run = this.store.getRun(runId);
      this.emit({
        type: 'run.cancel.requested',
        runId,
        sessionId: run?.sessionId ?? handle?.sessionId,
        agent: run?.agent ?? handle?.agent,
        status: 'cancelled',
        createdAt: Date.now(),
      });
    }
    return cancelled || Boolean(handle);
  }

  subscribe(filter: RuntimeEventFilter, listener: RuntimeEventListener): RuntimeUnsubscribe {
    this.assertOpen();
    const subscription = { filter, listener };
    this.subscriptions.add(subscription);
    return () => {
      this.subscriptions.delete(subscription);
    };
  }

  listSessions(limit?: number): GatewaySessionRecord[] {
    this.assertOpen();
    return this.store.listSessions(limit);
  }

  getSession(sessionId: string): GatewaySessionRecord | null {
    this.assertOpen();
    return this.store.getSession(sessionId);
  }

  updateSessionTitle(sessionId: string, title: string): GatewaySessionRecord {
    this.assertOpen();
    const normalized = title.replace(/\s+/g, ' ').trim();
    if (!normalized) {
      throw new Error('Session title cannot be empty');
    }
    const session = this.store.updateSessionTitle(sessionId, normalized);
    if (!session) {
      throw new Error(`Session not found: ${sessionId}`);
    }
    return session;
  }

  deleteSession(sessionId: string): { deleted: boolean } {
    this.assertOpen();
    if ([...this.activeHandles.values()].some((handle) => handle.sessionId === sessionId)) {
      throw new Error(`Cannot delete session while a run is active: ${sessionId}`);
    }
    return {
      deleted: this.store.deleteSession(sessionId),
    };
  }

  getSessionMessages(sessionId: string): GatewayMessageRecord[] {
    this.assertOpen();
    return this.store.listMessages(sessionId);
  }

  searchSessions(query: string): GatewaySessionRecord[] {
    this.assertOpen();
    return this.store.searchSessions(query);
  }

  listRuns(sessionId: string): GatewayRunRecord[] {
    this.assertOpen();
    return this.store.listRuns(sessionId);
  }

  getRun(runId: string): GatewayRunRecord | null {
    this.assertOpen();
    return this.store.getRun(runId);
  }

  listRunEvents(runId: string): GatewayAgentEventRecord[] {
    this.assertOpen();
    return this.store.listAgentEvents(runId);
  }

  listSessionAgentEvents(sessionId: string): GatewayAgentEventRecord[] {
    this.assertOpen();
    return this.store.listSessionAgentEvents(sessionId);
  }

  listRawEvents(filter: { runId?: string; sessionId?: string } = {}): GatewayRawEventRecord[] {
    this.assertOpen();
    return this.store.listRawEvents(filter);
  }

  listRunFileChanges(runId: string): GatewayFileChangeRecord[] {
    this.assertOpen();
    return this.store.listFileChanges(runId);
  }

  readFilePreview(filePath: string): { path: string; content: string; truncated: boolean; binary: boolean } {
    this.assertOpen();
    const absolutePath = path.resolve(filePath);
    const allowedRoots = [
      this.config.workspace.sharedDir,
      ...this.config.workspace.addDirs,
    ].map((entry) => path.resolve(entry));
    if (!allowedRoots.some((root) => isPathInside(absolutePath, root))) {
      throw new Error(`File preview is restricted to the active work project and addDirs: ${absolutePath}`);
    }
    const stat = fs.statSync(absolutePath);
    if (!stat.isFile()) {
      throw new Error(`File preview target is not a file: ${absolutePath}`);
    }
    const truncated = stat.size > MAX_PREVIEW_BYTES;
    const buffer = fs.readFileSync(absolutePath).subarray(0, MAX_PREVIEW_BYTES);
    const binary = buffer.includes(0);
    return {
      path: absolutePath,
      content: binary ? '' : buffer.toString('utf-8'),
      truncated,
      binary,
    };
  }

  close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    for (const runId of this.activeHandles.keys()) {
      void this.controller.cancelRun(runId).catch(() => undefined);
    }
    this.subscriptions.clear();
    this.store.close();
  }

  private emitRunFinished(result: GatewayRunControllerResult): void {
    this.emit({
      type: `run.${result.status}`,
      runId: result.runId,
      sessionId: result.sessionId,
      agent: result.agent,
      status: result.status,
      error: result.error,
      createdAt: Date.now(),
    });
  }

  private emit(event: RuntimeEvent): void {
    for (const subscription of [...this.subscriptions]) {
      if (subscription.filter.runId && subscription.filter.runId !== event.runId) {
        continue;
      }
      if (subscription.filter.sessionId && subscription.filter.sessionId !== event.sessionId) {
        continue;
      }
      subscription.listener(event);
    }
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new Error('TestSpec runtime service is closed');
    }
  }
}

function isPathInside(candidate: string, parent: string): boolean {
  const relative = path.relative(parent, candidate);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}
