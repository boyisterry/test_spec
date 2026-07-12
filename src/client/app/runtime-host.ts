import { EventEmitter } from 'node:events';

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
import type { DesktopAppInfo } from '../core/desktop-bridge.js';

const require = createRequire(import.meta.url);
const { version } = require('../../../package.json') as { version: string };

type RuntimeHostEvent = 'event';

export class ClientRuntimeHost {
  private config: ResolvedGatewayConfig;
  private service: TestSpecRuntimeService;
  private serviceUnsubscribe: (() => void) | undefined;
  private readonly events = new EventEmitter();

  constructor(
    private readonly projectRoot: string,
    trustProject: boolean
  ) {
    this.config = loadGatewayConfig(projectRoot);
    this.ensureTrusted(trustProject);
    this.service = new TestSpecRuntimeService(this.config);
    this.subscribeToService();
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
    return this.replaceConfig(updateGatewayConfig(this.config.projectRoot, this.paramsRecord(patch)));
  }

  updateAgent(params: Record<string, unknown>): ResolvedGatewayConfig {
    return this.replaceConfig(this.service.updateAgent(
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
    return this.replaceConfig(this.service.setMasterAgent(agentName));
  }

  removeAgent(agentName: string): ResolvedGatewayConfig {
    return this.replaceConfig(this.service.removeAgent(agentName));
  }

  listAgentTemplates() {
    return this.service.listAgentTemplates();
  }

  addAgentFromTemplate(params: Record<string, unknown>): ResolvedGatewayConfig {
    return this.replaceConfig(this.service.addAgentFromTemplate(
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
    return importGatewaySkill(
      this.config,
      String(params.sourcePath ?? params.path ?? ''),
      typeof params.skillId === 'string' || typeof params.id === 'string'
        ? String(params.skillId ?? params.id)
        : undefined
    );
  }

  updateSkill(params: Record<string, unknown>) {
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

  close(): void {
    this.serviceUnsubscribe?.();
    this.service.close();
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

  private replaceConfig(config: ResolvedGatewayConfig): ResolvedGatewayConfig {
    this.serviceUnsubscribe?.();
    this.service.close();
    this.config = config;
    new ProjectTrustRegistry(this.config.server.dataDir).trust(this.config.projectRoot);
    this.service = new TestSpecRuntimeService(this.config);
    this.subscribeToService();
    return this.config;
  }

  private replaceAfterDocumentChange<T>(result: T): T {
    this.replaceConfig(loadGatewayConfig(this.config.projectRoot));
    return result;
  }

  private subscribeToService(): void {
    const filter: RuntimeEventFilter = {};
    this.serviceUnsubscribe = this.service.subscribe(filter, (event) => {
      this.events.emit('event', event);
    });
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
