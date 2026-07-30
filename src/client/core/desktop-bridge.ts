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

export interface DesktopAppInfo {
  projectRoot: string;
  platform: NodeJS.Platform;
  version: string;
  needsSetup: boolean;
  config: ResolvedGatewayConfig;
}

export interface FileDialogFilter {
  name: string;
  extensions: string[];
}

export interface FilePreview {
  path: string;
  content: string;
  truncated: boolean;
  binary: boolean;
}

export interface DesktopBridge {
  onEvent(listener: (event: RuntimeEvent) => void): () => void;
  sendMessage(input: { prompt: string; sessionId?: string; agent?: string }): Promise<RuntimeRunHandle>;
  cancelRun(runId: string): Promise<{ cancelled: boolean }>;
  getEffectiveConfig(): Promise<ResolvedGatewayConfig>;
  updateConfig(patch: Partial<GatewayProjectConfigInput>): Promise<ResolvedGatewayConfig>;
  updateAgent(input: {
    agentName: string;
    description: string;
    prompt: string;
    cwd?: string;
    skills?: string[];
    args?: GatewayAgentArgs;
    makeMaster?: boolean;
  }): Promise<ResolvedGatewayConfig>;
  setMasterAgent(agentName: string): Promise<ResolvedGatewayConfig>;
  removeAgent(agentName: string): Promise<ResolvedGatewayConfig>;
  listAgentTemplates(): Promise<GatewayAgentTemplateSummary[]>;
  addAgentFromTemplate(input: {
    templateName: string;
    agentName?: string;
    makeMaster?: boolean;
  }): Promise<ResolvedGatewayConfig>;
  getSkill(skillId: string): Promise<GatewayDocument>;
  listSkills(): Promise<GatewaySkillSummary[]>;
  importSkill(input: { sourcePath: string; skillId?: string }): Promise<GatewayDocument>;
  updateSkill(input: { skillId: string; content: string; scope?: 'project' | 'global' }): Promise<GatewayDocument>;
  getPrompt(promptId: string): Promise<GatewayDocument>;
  updatePrompt(input: { promptId: string; content: string; promptPath?: string }): Promise<GatewayDocument>;
  listSessions(limit?: number): Promise<GatewaySessionRecord[]>;
  getSession(sessionId: string): Promise<GatewaySessionRecord | null>;
  updateSessionTitle(input: { sessionId: string; title: string }): Promise<GatewaySessionRecord>;
  deleteSession(sessionId: string): Promise<{ deleted: boolean }>;
  getSessionMessages(sessionId: string): Promise<GatewayMessageRecord[]>;
  searchSessions(query: string): Promise<GatewaySessionRecord[]>;
  listRuns(sessionId: string): Promise<GatewayRunRecord[]>;
  getRun(runId: string): Promise<GatewayRunRecord | null>;
  listRunEvents(runId: string): Promise<GatewayAgentEventRecord[]>;
  listSessionAgentEvents(sessionId: string): Promise<GatewayAgentEventRecord[]>;
  listRawEvents(filter?: { runId?: string; sessionId?: string }): Promise<GatewayRawEventRecord[]>;
  listRunFileChanges(runId: string): Promise<GatewayFileChangeRecord[]>;
  readFilePreview(filePath: string): Promise<FilePreview>;
  listGoals(): Promise<OrchestrationGoalRecord[]>;
  getGoalSnapshot(goalId: string): Promise<GoalSnapshot>;
  createGoal(input: { objective: string; leaderAgent?: string; maxLoops?: number }): Promise<OrchestrationGoalRecord>;
  startGoal(goalId: string): Promise<OrchestrationGoalRecord>;
  pauseGoal(goalId: string): Promise<OrchestrationGoalRecord>;
  resumeGoal(goalId: string): Promise<OrchestrationGoalRecord>;
  cancelGoal(goalId: string): Promise<OrchestrationGoalRecord>;
  advanceGoal(goalId: string): Promise<OrchestrationGoalRecord>;
  selectDirectory(): Promise<string | null>;
  selectFile(options?: { filters?: FileDialogFilter[] }): Promise<string | null>;
  getAppInfo(): Promise<DesktopAppInfo>;
}

declare global {
  interface Window {
    testspec: DesktopBridge;
  }
}
