import { EventEmitter } from 'node:events';
import * as path from 'node:path';

import { createRequire } from 'node:module';

import {
  loadGatewayConfig,
  type GatewayAgentArgs,
  type GatewayProjectConfigInput,
  type ResolvedGatewayConfig,
} from '../../gateway/config/index.js';
import {
  importGatewaySkill,
  updateGatewayConfig,
  type GatewayOverlayScope,
} from '../../gateway/documents/index.js';
import { TestSpecRuntimeService, type RuntimeEvent, type RuntimeEventFilter } from '../../gateway/service/index.js';
import { ProjectTrustRegistry } from '../../gateway/trust/index.js';
import {
  OrchestrationEngine,
  OrchestrationSqliteStore,
  type GoalSnapshot,
  type OrchestrationGoalRecord,
} from '../../gateway/orchestration/index.js';
import type { DesktopAppInfo } from '../core/desktop-bridge.js';

const require = createRequire(import.meta.url);
const { version } = require('../../../package.json') as { version: string };

type RuntimeHostEvent = 'event';

export class ClientRuntimeHost {
  private config: ResolvedGatewayConfig;
  private service: TestSpecRuntimeService;
  private serviceUnsubscribe: (() => void) | undefined;
  private orchestrationStore: OrchestrationSqliteStore;
  private orchestration: OrchestrationEngine;
  private orchestrationUnsubscribe: (() => void) | undefined;
  private readonly events = new EventEmitter();

  constructor(
    private readonly projectRoot: string,
    trustProject: boolean
  ) {
    this.config = loadGatewayConfig(projectRoot);
    this.ensureTrusted(trustProject);
    this.service = new TestSpecRuntimeService(this.config);
    this.orchestrationStore = new OrchestrationSqliteStore(path.join(this.config.server.dataDir, 'gateway.db'));
    this.orchestration = this.createOrchestrationEngine();
    this.subscribeToService();
    this.subscribeToOrchestration();
    if (this.config.orchestration.autoResume) void this.orchestration.recoverInterruptedGoals(true);
  }

  on(eventName: RuntimeHostEvent, listener: (event: RuntimeEvent) => void): () => void {
    this.events.on(eventName, listener);
    return () => {
      this.events.off(eventName, listener);
    };
  }

  getAppInfo(): DesktopAppInfo {
    return {
      projectRoot: this.config.projectRoot,
      platform: process.platform,
      version,
      needsSetup: !this.config.workspace.sharedDirConfigured,
      config: this.config,
    };
  }

  sendMessage(params: Record<string, unknown>) {
    this.assertReadyForRun();
    return this.service.sendMessage({
      prompt: typeof params.prompt === 'string' ? params.prompt : '',
      sessionId: typeof params.sessionId === 'string' ? params.sessionId : undefined,
      agent: typeof params.agent === 'string' ? params.agent : undefined,
    });
  }

  async cancelRun(runId: string): Promise<{ cancelled: boolean }> {
    return {
      cancelled: await this.service.cancelRun(runId),
    };
  }

  getEffectiveConfig(): ResolvedGatewayConfig {
    return this.config;
  }

  updateConfig(patch: unknown): ResolvedGatewayConfig {
    if (this.service.hasActiveRuns()) {
      throw new Error('Cannot change work-project or runtime configuration while a run is active.');
    }
    if (this.hasActiveGoals()) {
      throw new Error('Cannot change runtime configuration while an orchestration goal is active.');
    }
    return this.adoptConfig(updateGatewayConfig(this.config.projectRoot, this.paramsRecord(patch)));
  }

  updateAgent(params: Record<string, unknown>): ResolvedGatewayConfig {
    this.assertNoActiveGoalConfigChange();
    return this.adoptConfig(this.service.updateAgent(
      String(params.agentName ?? params.name ?? ''),
      {
        description: String(params.description ?? ''),
        prompt: String(params.prompt ?? ''),
        skills: this.paramsStringArray(params.skills),
        args: this.paramsAgentArgs(params.args),
        makeMaster: params.makeMaster === true,
      }
    ));
  }

  setMasterAgent(agentName: string): ResolvedGatewayConfig {
    this.assertNoActiveGoalConfigChange();
    return this.adoptConfig(this.service.setMasterAgent(agentName));
  }

  removeAgent(agentName: string): ResolvedGatewayConfig {
    this.assertNoActiveGoalConfigChange();
    return this.adoptConfig(this.service.removeAgent(agentName));
  }

  listAgentTemplates() {
    return this.service.listAgentTemplates();
  }

  addAgentFromTemplate(params: Record<string, unknown>): ResolvedGatewayConfig {
    this.assertNoActiveGoalConfigChange();
    return this.adoptConfig(this.service.addAgentFromTemplate(
      String(params.templateName ?? params.template ?? ''),
      typeof params.agentName === 'string' || typeof params.name === 'string'
        ? String(params.agentName ?? params.name)
        : undefined,
      params.makeMaster === true
    ));
  }

  getSkill(skillId: string) {
    return this.service.getSkill(skillId);
  }

  listSkills() {
    return this.service.listSkills();
  }

  importSkill(params: Record<string, unknown>) {
    this.assertNoActiveGoalConfigChange();
    return importGatewaySkill(
      this.config,
      String(params.sourcePath ?? params.path ?? ''),
      typeof params.skillId === 'string' || typeof params.id === 'string'
        ? String(params.skillId ?? params.id)
        : undefined
    );
  }

  updateSkill(params: Record<string, unknown>) {
    this.assertNoActiveGoalConfigChange();
    const scope: GatewayOverlayScope = params.scope === 'global' ? 'global' : 'project';
    return this.service.updateSkill(
      String(params.skillId ?? params.id ?? ''),
      String(params.content ?? ''),
      scope
    );
  }

  getPrompt(promptId: string) {
    return this.service.getPrompt(promptId);
  }

  updatePrompt(params: Record<string, unknown>) {
    this.assertNoActiveGoalConfigChange();
    return this.replaceAfterDocumentChange(this.service.updatePrompt(
      String(params.promptId ?? params.id ?? ''),
      String(params.content ?? ''),
      typeof params.promptPath === 'string' ? params.promptPath : undefined
    ));
  }

  listSessions(limit?: number) {
    return this.service.listSessions(limit);
  }

  getSession(sessionId: string) {
    return this.service.getSession(sessionId);
  }

  updateSessionTitle(params: Record<string, unknown>) {
    return this.service.updateSessionTitle(
      String(params.sessionId ?? ''),
      String(params.title ?? '')
    );
  }

  deleteSession(sessionId: string) {
    return this.service.deleteSession(sessionId);
  }

  getSessionMessages(sessionId: string) {
    return this.service.getSessionMessages(sessionId);
  }

  searchSessions(query: string) {
    return this.service.searchSessions(query);
  }

  listRuns(sessionId: string) {
    return this.service.listRuns(sessionId);
  }

  getRun(runId: string) {
    return this.service.getRun(runId);
  }

  listRunEvents(runId: string) {
    return this.service.listRunEvents(runId);
  }

  listSessionAgentEvents(sessionId: string) {
    return this.service.listSessionAgentEvents(sessionId);
  }

  listRawEvents(params: Record<string, unknown> = {}) {
    return this.service.listRawEvents({
      runId: typeof params.runId === 'string' ? params.runId : undefined,
      sessionId: typeof params.sessionId === 'string' ? params.sessionId : undefined,
    });
  }

  listRunFileChanges(runId: string) {
    return this.service.listRunFileChanges(runId);
  }

  readFilePreview(filePath: string) {
    return this.service.readFilePreview(filePath);
  }

  listGoals(): OrchestrationGoalRecord[] {
    return this.orchestrationStore.listGoals(this.config.projectRoot);
  }

  getGoalSnapshot(goalId: string): GoalSnapshot {
    return this.orchestration.getSnapshot(goalId);
  }

  async createGoal(params: Record<string, unknown>): Promise<OrchestrationGoalRecord> {
    this.assertReadyForRun();
    const active = this.config.activeWorkProject;
    if (!active) throw new Error('Select an active work project before creating a goal.');
    return this.orchestration.createGoal({
      projectRoot: this.config.projectRoot,
      workProject: active.name,
      workDir: active.workDir,
      objective: String(params.objective ?? ''),
      leaderAgent: typeof params.leaderAgent === 'string' ? params.leaderAgent : this.config.masterAgent,
      maxLoops: typeof params.maxLoops === 'number' ? params.maxLoops : this.config.orchestration.maxPlanRevisions,
    });
  }

  async startGoal(goalId: string): Promise<OrchestrationGoalRecord> {
    const goal = await this.orchestration.startGoal(goalId);
    void this.orchestration.runGoal(goalId);
    return goal;
  }

  pauseGoal(goalId: string): Promise<OrchestrationGoalRecord> {
    return this.orchestration.pauseGoal(goalId);
  }

  async resumeGoal(goalId: string): Promise<OrchestrationGoalRecord> {
    const goal = await this.orchestration.resumeGoal(goalId);
    void this.orchestration.runGoal(goalId);
    return goal;
  }

  cancelGoal(goalId: string): Promise<OrchestrationGoalRecord> {
    return this.orchestration.cancelGoal(goalId);
  }

  async advanceGoal(goalId: string): Promise<OrchestrationGoalRecord> {
    return (await this.orchestration.advanceGoal(goalId)).goal;
  }

  close(): void {
    this.serviceUnsubscribe?.();
    this.orchestrationUnsubscribe?.();
    this.service.close();
    this.orchestrationStore.close();
    this.events.removeAllListeners();
  }

  private ensureTrusted(trustProject: boolean): void {
    const trust = new ProjectTrustRegistry(this.config.server.dataDir);
    if (trustProject) {
      trust.trust(this.config.projectRoot);
    }
    if (!trust.isTrusted(this.config.projectRoot)) {
      throw new Error(
        `Project is not trusted for runtime execution: ${this.config.projectRoot}. ` +
        'Restart the client with --trust-project after reviewing this repository.'
      );
    }
  }

  private adoptConfig(config: ResolvedGatewayConfig): ResolvedGatewayConfig {
    const dataDirChanged = config.server.dataDir !== this.config.server.dataDir;
    this.config = config;
    new ProjectTrustRegistry(this.config.server.dataDir).trust(this.config.projectRoot);
    if (dataDirChanged) {
      if (this.service.hasActiveRuns()) {
        throw new Error('Cannot change server.dataDir while a run is active.');
      }
      this.serviceUnsubscribe?.();
      this.orchestrationUnsubscribe?.();
      this.service.close();
      this.orchestrationStore.close();
      this.service = new TestSpecRuntimeService(this.config);
      this.orchestrationStore = new OrchestrationSqliteStore(path.join(this.config.server.dataDir, 'gateway.db'));
      this.orchestration = this.createOrchestrationEngine();
      this.subscribeToService();
      this.subscribeToOrchestration();
    } else {
      this.service.replaceEffectiveConfig(config);
      this.orchestrationUnsubscribe?.();
      this.orchestration = this.createOrchestrationEngine();
      this.subscribeToOrchestration();
    }
    return this.config;
  }

  private replaceAfterDocumentChange<T>(result: T): T {
    this.adoptConfig(loadGatewayConfig(this.config.projectRoot));
    return result;
  }

  private subscribeToService(): void {
    const filter: RuntimeEventFilter = {};
    this.serviceUnsubscribe = this.service.subscribe(filter, (event) => {
      this.events.emit('event', event);
    });
  }

  private subscribeToOrchestration(): void {
    this.orchestrationUnsubscribe = this.orchestration.onEvent((event) => {
      this.events.emit('event', {
        type: event.type,
        goalId: event.goalId,
        orchestrationEvent: event,
        createdAt: event.createdAt,
      } satisfies RuntimeEvent);
    });
  }

  private createOrchestrationEngine(): OrchestrationEngine {
    const options = this.config.orchestration;
    return new OrchestrationEngine(this.orchestrationStore, undefined, {
      leaseTtlMs: options.leaseTimeoutMs,
      maxParallelAgents: options.maxParallelAgents,
      maxAttemptsPerStep: options.maxAttemptsPerStep,
      maxPlanRevisions: options.maxPlanRevisions,
      maxReworkRounds: options.maxReworkRounds,
      requireFinalReview: options.requireFinalReview,
      reviewerAgent: options.reviewerAgent,
    });
  }

  private hasActiveGoals(): boolean {
    return this.orchestrationStore.listGoals(this.config.projectRoot).some((goal) =>
      !['draft', 'completed', 'failed', 'cancelled'].includes(goal.status)
    );
  }

  private assertNoActiveGoalConfigChange(): void {
    if (this.hasActiveGoals()) {
      throw new Error('Pause is not a configuration boundary. Complete or cancel the active goal before changing agents, skills, or prompts.');
    }
  }

  private assertReadyForRun(): void {
    if (!this.config.workspace.sharedDirConfigured) {
      throw new Error('Set a work project directory before starting a run.');
    }
  }

  private paramsRecord(value: unknown): Partial<GatewayProjectConfigInput> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Partial<GatewayProjectConfigInput>
      : {};
  }

  private paramsStringArray(value: unknown): string[] | undefined {
    if (Array.isArray(value)) {
      return value
        .filter((entry): entry is string => typeof entry === 'string')
        .map((entry) => entry.trim())
        .filter(Boolean);
    }
    if (typeof value === 'string') {
      const entries = value.split(/[\n,]/).map((entry) => entry.trim()).filter(Boolean);
      return entries.length > 0 ? entries : [];
    }
    return undefined;
  }

  private paramsAgentArgs(value: unknown): GatewayAgentArgs | undefined {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return undefined;
    }
    const input = value as Record<string, unknown>;
    const args: GatewayAgentArgs = {};
    if (typeof input.outputFormat === 'string' && input.outputFormat.trim()) {
      args.outputFormat = input.outputFormat.trim() as GatewayAgentArgs['outputFormat'];
    }
    if (typeof input.permissionMode === 'string' && input.permissionMode.trim()) {
      args.permissionMode = input.permissionMode.trim() as GatewayAgentArgs['permissionMode'];
    }
    if (typeof input.model === 'string' && input.model.trim()) {
      args.model = input.model.trim();
    }
    if (typeof input.effort === 'string' && input.effort.trim()) {
      args.effort = input.effort.trim() as GatewayAgentArgs['effort'];
    }
    for (const key of ['verbose', 'includePartialMessages']) {
      if (typeof input[key] === 'boolean') {
        args[key as 'verbose' | 'includePartialMessages'] = input[key];
      }
    }
    const extraArgs = this.paramsStringArray(input.extraArgs);
    if (extraArgs && extraArgs.length > 0) {
      args.extraArgs = extraArgs;
    }
    return args;
  }
}
