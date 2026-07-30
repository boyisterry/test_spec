import type { GatewayAgentArgs, ResolvedGatewayConfig } from '../../gateway/config/index.js';
import type { GatewayProjectConfigInput } from '../../gateway/config/schema.js';
import type { GatewayDocument, GatewayAgentTemplateSummary, GatewaySkillSummary } from '../../gateway/documents/index.js';
import type { RuntimeEvent, RuntimeRunHandle } from '../../gateway/service/index.js';
import type {
  GatewayAgentEventRecord,
  GatewayFileChangeRecord,
  GatewayMessageRecord,
  GatewayRawEventRecord,
  GatewayRunRecord,
  GatewaySessionRecord,
} from '../../gateway/store/types.js';
import type { GoalSnapshot, OrchestrationGoalRecord } from '../../gateway/orchestration/index.js';
import type { DesktopAppInfo, FileDialogFilter, FilePreview } from './desktop-bridge.js';
import { TestSpecClientState } from './session-model.js';

type DesktopListener = (event: RuntimeEvent) => void;
type DesktopUnsubscribe = () => void;

export class DesktopRuntimeClient {
  readonly state = new TestSpecClientState();
  private readonly listeners = new Set<DesktopListener>();
  private bridgeUnsubscribe?: DesktopUnsubscribe;
  private isConnected = false;

  get connected(): boolean {
    return this.isConnected;
  }

  onEvent(listener: DesktopListener): DesktopUnsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async connect(): Promise<void> {
    if (this.isConnected) {
      return;
    }
    this.bridgeUnsubscribe = window.testspec.onEvent((event) => {
      this.state.applyRuntimeEvent(event);
      for (const listener of [...this.listeners]) {
        listener(event);
      }
    });
    this.isConnected = true;
  }

  getAppInfo(): Promise<DesktopAppInfo> {
    return window.testspec.getAppInfo();
  }

  selectDirectory(): Promise<string | null> {
    return window.testspec.selectDirectory();
  }

  selectFile(options: { filters?: FileDialogFilter[] } = {}): Promise<string | null> {
    return window.testspec.selectFile(options);
  }

  sendMessage(input: { prompt: string; sessionId?: string; agent?: string }): Promise<RuntimeRunHandle> {
    return window.testspec.sendMessage(input);
  }

  async cancelRun(runId: string): Promise<boolean> {
    const result = await window.testspec.cancelRun(runId);
    return result.cancelled;
  }

  getEffectiveConfig(): Promise<ResolvedGatewayConfig> {
    return window.testspec.getEffectiveConfig();
  }

  updateConfig(patch: Partial<GatewayProjectConfigInput>): Promise<ResolvedGatewayConfig> {
    return window.testspec.updateConfig(patch);
  }

  updateAgent(input: {
    agentName: string;
    description: string;
    prompt: string;
    skills?: string[];
    args?: GatewayAgentArgs;
    makeMaster?: boolean;
  }): Promise<ResolvedGatewayConfig> {
    return window.testspec.updateAgent(input);
  }

  setMasterAgent(agentName: string): Promise<ResolvedGatewayConfig> {
    return window.testspec.setMasterAgent(agentName);
  }

  removeAgent(agentName: string): Promise<ResolvedGatewayConfig> {
    return window.testspec.removeAgent(agentName);
  }

  listAgentTemplates(): Promise<GatewayAgentTemplateSummary[]> {
    return window.testspec.listAgentTemplates();
  }

  addAgentFromTemplate(input: {
    templateName: string;
    agentName?: string;
    makeMaster?: boolean;
  }): Promise<ResolvedGatewayConfig> {
    return window.testspec.addAgentFromTemplate(input);
  }

  getSkill(skillId: string): Promise<GatewayDocument> {
    return window.testspec.getSkill(skillId);
  }

  listSkills(): Promise<GatewaySkillSummary[]> {
    return window.testspec.listSkills();
  }

  importSkill(input: { sourcePath: string; skillId?: string }): Promise<GatewayDocument> {
    return window.testspec.importSkill(input);
  }

  updateSkill(input: { skillId: string; content: string; scope?: 'project' | 'global' }): Promise<GatewayDocument> {
    return window.testspec.updateSkill(input);
  }

  getPrompt(promptId: string): Promise<GatewayDocument> {
    return window.testspec.getPrompt(promptId);
  }

  updatePrompt(input: { promptId: string; content: string; promptPath?: string }): Promise<GatewayDocument> {
    return window.testspec.updatePrompt(input);
  }

  listSessions(limit?: number): Promise<GatewaySessionRecord[]> {
    return window.testspec.listSessions(limit);
  }

  getSession(sessionId: string): Promise<GatewaySessionRecord | null> {
    return window.testspec.getSession(sessionId);
  }

  updateSessionTitle(input: { sessionId: string; title: string }): Promise<GatewaySessionRecord> {
    return window.testspec.updateSessionTitle(input);
  }

  deleteSession(sessionId: string): Promise<{ deleted: boolean }> {
    return window.testspec.deleteSession(sessionId);
  }

  getSessionMessages(sessionId: string): Promise<GatewayMessageRecord[]> {
    return window.testspec.getSessionMessages(sessionId);
  }

  searchSessions(query: string): Promise<GatewaySessionRecord[]> {
    return window.testspec.searchSessions(query);
  }

  listRuns(sessionId: string): Promise<GatewayRunRecord[]> {
    return window.testspec.listRuns(sessionId);
  }

  getRun(runId: string): Promise<GatewayRunRecord | null> {
    return window.testspec.getRun(runId);
  }

  listRunEvents(runId: string): Promise<GatewayAgentEventRecord[]> {
    return window.testspec.listRunEvents(runId);
  }

  listSessionAgentEvents(sessionId: string): Promise<GatewayAgentEventRecord[]> {
    return window.testspec.listSessionAgentEvents(sessionId);
  }

  listRawEvents(filter: { runId?: string; sessionId?: string } = {}): Promise<GatewayRawEventRecord[]> {
    return window.testspec.listRawEvents(filter);
  }

  listRunFileChanges(runId: string): Promise<GatewayFileChangeRecord[]> {
    return window.testspec.listRunFileChanges(runId);
  }

  readFilePreview(filePath: string): Promise<FilePreview> {
    return window.testspec.readFilePreview(filePath);
  }

  listGoals(): Promise<OrchestrationGoalRecord[]> {
    return window.testspec.listGoals();
  }

  getGoalSnapshot(goalId: string): Promise<GoalSnapshot> {
    return window.testspec.getGoalSnapshot(goalId);
  }

  createGoal(input: { objective: string; leaderAgent?: string; maxLoops?: number }): Promise<OrchestrationGoalRecord> {
    return window.testspec.createGoal(input);
  }

  startGoal(goalId: string): Promise<OrchestrationGoalRecord> {
    return window.testspec.startGoal(goalId);
  }

  pauseGoal(goalId: string): Promise<OrchestrationGoalRecord> {
    return window.testspec.pauseGoal(goalId);
  }

  resumeGoal(goalId: string): Promise<OrchestrationGoalRecord> {
    return window.testspec.resumeGoal(goalId);
  }

  cancelGoal(goalId: string): Promise<OrchestrationGoalRecord> {
    return window.testspec.cancelGoal(goalId);
  }

  advanceGoal(goalId: string): Promise<OrchestrationGoalRecord> {
    return window.testspec.advanceGoal(goalId);
  }

  close(): void {
    this.bridgeUnsubscribe?.();
    this.bridgeUnsubscribe = undefined;
    this.isConnected = false;
    this.listeners.clear();
  }
}
