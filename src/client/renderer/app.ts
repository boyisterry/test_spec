import { DesktopRuntimeClient } from '../core/desktop-runtime-client.js';
import { resolveAgentPromptPath } from '../core/agent-prompt.js';
import { getAgentTemplateViews, getAgentViews } from '../core/config-model.js';
import { normalizeRuntimeStreamEvents, type ClientStreamUpdate } from '../core/stream-format.js';
import type { ResolvedGatewayConfig } from '../../gateway/config/index.js';
import type { RuntimeEvent } from '../../gateway/service/index.js';
import type { GoalSnapshot, OrchestrationGoalRecord } from '../../gateway/orchestration/index.js';
import type {
  GatewayAgentEventRecord,
  GatewayFileChangeRecord,
  GatewayMessageRecord,
  GatewayRawEventRecord,
  GatewayRunRecord,
  GatewaySessionRecord,
} from '../../gateway/store/types.js';

interface SkillSummary {
  id: string;
  source: string;
  path: string;
}

type ElementMap = {
  [key: string]: HTMLElement;
};

const elements = bindElements([
  'status',
  'projectRoot',
  'projectList',
  'newChatButton',
  'newProjectButton',
  'settingsButton',
  'settingsOverlay',
  'settingsDrawer',
  'settingsActiveProject',
  'closeSettings',
  'setupForm',
  'setupProjectId',
  'setupRootDir',
  'browseSetupRoot',
  'activeProjectTitle',
  'activeProjectSubtitle',
  'projectNewChat',
  'focusTaskComposer',
  'runInspectorButton',
  'goalModeButton',
  'goalDrawer',
  'closeGoalDrawer',
  'goalForm',
  'goalObjective',
  'goalLeader',
  'goalList',
  'goalSummary',
  'goalSteps',
  'goalGates',
  'goalFindings',
  'startGoal',
  'pauseGoal',
  'resumeGoal',
  'advanceGoal',
  'cancelGoal',
  'runInspectorDrawer',
  'closeRunInspector',
  'runInspectorMeta',
  'runInspectorStatus',
  'runInspectorStats',
  'runInspectorTimeline',
  'runInspectorFiles',
  'runFilePreview',
  'runInspectorRecentEvents',
  'transcript',
  'composer',
  'prompt',
  'sessionId',
  'agent',
  'agentForm',
  'newAgentButton',
  'agentName',
  'agentDescription',
  'agentPromptPath',
  'agentPromptContent',
  'browseAgentPromptPath',
  'agentModel',
  'agentPermissionMode',
  'agentEffort',
  'agentExtraArgs',
  'agentSkills',
  'agentSkillDetails',
  'agentImportSkills',
  'agentMaster',
  'setMasterAgent',
  'removeAgent',
  'agentsConfig',
  'teamConfigForm',
  'teamMasterAgentName',
  'teamSystemPromptPath',
  'teamSystemPromptPathInput',
  'browseTeamSystemPromptPath',
  'teamSystemPromptContent',
  'refreshTeamConfig',
  'teamInsertedAgents',
  'teamAvailableAgents',
  'teamResponsibilities',
  'teamMasterAgent',
  'teamRegisteredResponsibilities',
  'cancelRun',
  'sessions',
  'search',
  'searchButton',
  'refreshSessions',
  'agentEvents',
  'runs',
  'rawEvents',
  'configForm',
  'configActiveProject',
  'configWorkProjectRoot',
  'configAddDirs',
  'configDataDir',
  'configClaudeExecutable',
  'configModel',
  'configPermissionMode',
  'configEnforceReview',
  'configReviewerAgent',
  'configPassPattern',
  'configRequireFinalReview',
  'configAutoResume',
  'configMaxParallelAgents',
  'configMaxAttemptsPerStep',
  'configMaxPlanRevisions',
  'configView',
  'refreshSkills',
  'skillList',
  'skillForm',
  'skillId',
  'skillContent',
  'skillImportForm',
  'importSkillPath',
  'importSkillId',
  'browseImportSkillPath',
  'promptForm',
  'promptId',
  'promptContent',
]);

let currentConfig: ResolvedGatewayConfig | null = null;
let selectedRawEventsRunId = '';
let selectedInspectorRunId = '';
let skillDetailsRequestId = 0;
let scheduledRunInspectorFrame: number | undefined;
const streamBubbles = new Map<string, HTMLElement>();
const inspectorRawEventsByRun = new Map<string, GatewayRawEventRecord[]>();
const sidebarSessionTitles = new Map<string, string>();
let openSessionMenuId = '';
let currentPromptPath = '';
let currentTeamAgentIds: string[] = [];
let editingAgentId = '';
let isCreatingAgent = false;
let selectedGoalId = '';
let scheduledGoalRefresh: number | undefined;

const client = new DesktopRuntimeClient();

client.onEvent(handleRuntimeEvent);

function bindElements(ids: string[]): ElementMap {
  const result: ElementMap = {};
  for (const id of ids) {
    const element = document.getElementById(id);
    if (!element) {
      throw new Error(`Missing UI element: ${id}`);
    }
    result[id] = element;
  }
  return result;
}

function input(id: string): HTMLInputElement {
  return elements[id] as HTMLInputElement;
}

function textarea(id: string): HTMLTextAreaElement {
  return elements[id] as HTMLTextAreaElement;
}

function select(id: string): HTMLSelectElement {
  return elements[id] as HTMLSelectElement;
}

function parseList(value: string): string[] {
  return value.split(/[\n,]/).map((entry) => entry.trim()).filter(Boolean);
}

function translateStatus(status: string): string {
  const map: Record<string, string> = {
    'ready': '就绪',
    'running': '进行中',
    'queued': '队列中',
    'completed': '已完成',
    'failed': '运行失败',
    'cancelled': '已取消',
    'cancelling': '正在取消',
    'finished': '已结束',
    'saved': '配置已保存',
    'connecting': '连接中...',
    'error': '客户端异常',
    'needs setup': '需要配置工作项目',
  };
  return map[status] || status;
}

function translateEventKind(kind: string): string {
  const map: Record<string, string> = {
    'started': '已启动',
    'message': '对话消息',
    'tool_call': '调用工具',
    'tool_result': '工具返回',
    'status': '状态更新',
    'completed': '运行成功',
    'failed': '运行失败',
    'cancelled': '运行取消',
  };
  return map[kind] || kind;
}

function setStatus(text: string, tone?: 'ready' | 'error'): void {
  elements.status.textContent = translateStatus(text);
  elements.status.className = `status${tone ? ` ${tone}` : ''}`;
}

function appendMessage(role: 'user' | 'assistant' | 'event', content: string, options: { label?: string } = {}): HTMLElement {
  const node = document.createElement('div');
  node.className = `message ${role}`;
  node.dataset.role = role;
  node.dataset.label = options.label ?? defaultMessageLabel(role);
  node.textContent = content;
  elements.transcript.appendChild(node);
  elements.transcript.scrollTop = elements.transcript.scrollHeight;
  return node;
}

function defaultMessageLabel(role: 'user' | 'assistant' | 'event'): string {
  if (role === 'user') {
    return '用户';
  }
  if (role === 'assistant') {
    return '模型';
  }
  return '';
}

function assistantMessageLabel(agentName?: string): string {
  return agentName ? `模型 · ${agentName}` : '模型';
}

function updateMessageLabel(node: HTMLElement, label: string | undefined): void {
  if (label) {
    node.dataset.label = label;
  }
}

function appendEventLine(content: string): void {
  appendMessage('event', content);
}

function displayError(error: unknown): void {
  setStatus('error', 'error');
  appendEventLine(error instanceof Error ? error.message : String(error));
}

function appendTextNode(parent: HTMLElement, className: string, text: string): HTMLElement {
  const node = document.createElement('span');
  node.className = className;
  node.textContent = text;
  parent.appendChild(node);
  return node;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringRecordField(record: Record<string, unknown>, ...fields: string[]): string | undefined {
  for (const field of fields) {
    const value = record[field];
    if (typeof value === 'string' && value.length > 0) {
      return value;
    }
  }
  return undefined;
}

function runtimeMessageItems(value: unknown): unknown[] {
  if (!isPlainRecord(value)) {
    return [];
  }
  if (Array.isArray(value.content)) {
    return value.content;
  }
  if (isPlainRecord(value.message) && Array.isArray(value.message.content)) {
    return value.message.content;
  }
  return [];
}

function runtimeSubAgentName(value: unknown): string | undefined {
  if (!isPlainRecord(value)) {
    return undefined;
  }
  const direct = stringRecordField(value, 'subagent_type', 'subagentType');
  if (direct) {
    return direct;
  }
  for (const item of runtimeMessageItems(value)) {
    if (!isPlainRecord(item) || item.type !== 'tool_use') {
      continue;
    }
    const input = isPlainRecord(item.input) ? item.input : {};
    const subAgentName = stringRecordField(input, 'subagent_type', 'subagentType');
    if (subAgentName) {
      return subAgentName;
    }
  }
  return undefined;
}

function runtimeEventAgentName(event: RuntimeEvent): string | undefined {
  const data = event.event?.eventData;
  const record = isPlainRecord(data) ? data : {};
  return stringRecordField(record, 'agentName', 'agent_name', 'agent') ??
    runtimeSubAgentName(record) ??
    event.agent;
}

function streamAgentName(event: RuntimeEvent, stream: ClientStreamUpdate): string | undefined {
  if (stream.agentName) {
    return stream.agentName;
  }
  if (stream.kind === 'assistant_message' || stream.kind === 'assistant_delta') {
    const data = event.event?.eventData;
    const record = isPlainRecord(data) ? data : {};
    return stringRecordField(record, 'agentName', 'agent_name', 'agent', 'subagent_type', 'subagentType') ?? event.agent;
  }
  return runtimeEventAgentName(event);
}

function streamBubbleKey(event: RuntimeEvent, stream: ClientStreamUpdate): string {
  return [
    event.runId || 'current',
    streamAgentName(event, stream) || event.agent || 'agent',
    stream.instanceId || 'default',
  ].join('::');
}

function clearRunStreamBubbles(runId: string): void {
  for (const key of streamBubbles.keys()) {
    if (key === runId || key.startsWith(`${runId}::`)) {
      streamBubbles.delete(key);
    }
  }
}

function appendSkillChips(parent: HTMLElement, skillIds: string[], emptyText: string): void {
  const list = document.createElement('span');
  list.className = 'skill-chip-list';
  if (skillIds.length === 0) {
    appendTextNode(list, 'skill-chip empty', emptyText);
  } else {
    for (const skillId of skillIds) {
      appendTextNode(list, 'skill-chip', skillId);
    }
  }
  parent.appendChild(list);
}

function compactPath(inputPath: string): string {
  if (!inputPath) {
    return '';
  }
  const normalized = inputPath.replace(/\\/g, '/');
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length <= 3) {
    return inputPath;
  }
  return `.../${parts.slice(-3).join('/')}`;
}

function compactSessionId(sessionId: string): string {
  return sessionId.length > 8 ? sessionId.slice(0, 8) : sessionId;
}

function formatRelativeTime(timestamp: number): string {
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) {
    return 'now';
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h`;
  }
  return `${Math.floor(hours / 24)}d`;
}

function sessionProjectName(session: { metadata?: Record<string, unknown> }, config: ResolvedGatewayConfig): string {
  const metadataProject = session.metadata?.activeProject;
  return typeof metadataProject === 'string' && metadataProject.length > 0
    ? metadataProject
    : config.activeProject ?? '';
}

function sessionMetadataTitle(session: { metadata?: Record<string, unknown> }): string | undefined {
  const title = session.metadata?.title;
  return typeof title === 'string' && title.trim().length > 0 ? title.trim() : undefined;
}

function sessionSidebarTitle(session: { id: string; metadata?: Record<string, unknown> }): string {
  return sessionMetadataTitle(session) ?? sidebarSessionTitles.get(session.id) ?? `会话 ${compactSessionId(session.id)}`;
}

function makeSessionTitle(content: string | undefined, sessionId: string): string {
  const normalized = (content ?? '').replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return `会话 ${compactSessionId(sessionId)}`;
  }
  return normalized.length > 28 ? `${normalized.slice(0, 27)}…` : normalized;
}

function visibleTranscriptMessages(messages: GatewayMessageRecord[], runs: GatewayRunRecord[]): GatewayMessageRecord[] {
  const runPromptTimestamps = new Set(runs.map((run) => run.createdAt));
  return messages.filter((message) => message.role !== 'user' || runPromptTimestamps.has(message.createdAt));
}

function historicalAssistantLabel(message: GatewayMessageRecord, events: GatewayAgentEventRecord[]): string | undefined {
  if (message.role !== 'assistant' && message.role !== 'system') {
    return undefined;
  }
  if (message.agentName) {
    return assistantMessageLabel(message.agentName);
  }
  const match = events
    .filter((event) => event.eventKind === 'message' && event.content === message.content)
    .sort((left, right) =>
      Math.abs(left.createdAt - message.createdAt) - Math.abs(right.createdAt - message.createdAt)
    )[0];
  return assistantMessageLabel(match?.agentName);
}

async function refreshSidebarSessionTitles(sessions: Array<{ id: string }>): Promise<void> {
  const missing = sessions.filter((session) => {
    const known = client.state.sessions.get(session.id);
    if (known) {
      const title = sessionMetadataTitle(known);
      if (title) {
        sidebarSessionTitles.set(session.id, title);
        return false;
      }
    }
    return !sidebarSessionTitles.has(session.id);
  });
  await Promise.all(missing.map(async (session) => {
    try {
      const [messages, runs] = await Promise.all([
        client.getSessionMessages(session.id),
        client.listRuns(session.id),
      ]);
      const visibleMessages = visibleTranscriptMessages(messages, runs);
      const firstUserMessage = visibleMessages.find((message) => message.role === 'user') ?? visibleMessages[0];
      sidebarSessionTitles.set(session.id, makeSessionTitle(firstUserMessage?.content, session.id));
    } catch {
      sidebarSessionTitles.set(session.id, `会话 ${compactSessionId(session.id)}`);
    }
  }));
}

async function editSessionTitle(session: GatewaySessionRecord): Promise<void> {
  const currentTitle = sessionSidebarTitle(session);
  const nextTitle = window.prompt('编辑会话标题', currentTitle);
  if (nextTitle === null) {
    return;
  }
  const normalized = nextTitle.replace(/\s+/g, ' ').trim();
  if (!normalized) {
    appendEventLine('会话标题不能为空。');
    return;
  }
  const updated = await client.updateSessionTitle({ sessionId: session.id, title: normalized });
  sidebarSessionTitles.set(session.id, sessionMetadataTitle(updated) ?? normalized);
  const sessions = await client.listSessions(50);
  client.state.setSessions(sessions);
  await refreshSidebarSessionTitles(sessions);
  if (currentConfig) {
    renderProjectSpaces(currentConfig);
  }
  renderSessions(sessions, { updateState: false });
  setStatus('saved', 'ready');
}

async function deleteSession(session: GatewaySessionRecord): Promise<void> {
  if (!window.confirm(`确定删除会话“${sessionSidebarTitle(session)}”吗？此操作会删除该会话的消息、运行记录和文件变更记录。`)) {
    return;
  }
  const activeSessionId = input('sessionId').value.trim();
  await client.deleteSession(session.id);
  sidebarSessionTitles.delete(session.id);
  client.state.sessions.delete(session.id);
  client.state.messagesBySession.delete(session.id);
  if (activeSessionId === session.id) {
    input('sessionId').value = '';
    elements.transcript.textContent = '';
    elements.agentEvents.textContent = '';
    elements.runs.textContent = '';
    elements.rawEvents.textContent = '选择一条 run 查看原始事件。';
    client.state.resetActiveSession();
    selectedRawEventsRunId = '';
    selectedInspectorRunId = '';
    renderRunInspector();
  }
  const sessions = await client.listSessions(50);
  client.state.setSessions(sessions);
  await refreshSidebarSessionTitles(sessions);
  if (currentConfig) {
    renderProjectSpaces(currentConfig);
  }
  renderSessions(sessions, { updateState: false });
  setStatus('saved', 'ready');
}

function closeSessionMenus(): void {
  if (!openSessionMenuId) {
    return;
  }
  openSessionMenuId = '';
  if (currentConfig) {
    renderProjectSpaces(currentConfig);
  }
  renderSessions([...client.state.sessions.values()], { updateState: false });
}

function createSessionMenu(session: GatewaySessionRecord, afterAction?: () => void): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'session-menu-wrap';
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'session-menu-trigger';
  trigger.setAttribute('aria-label', '会话操作');
  trigger.title = '会话操作';
  trigger.textContent = '…';
  trigger.addEventListener('click', (event) => {
    event.stopPropagation();
    openSessionMenuId = openSessionMenuId === session.id ? '' : session.id;
    if (currentConfig) {
      renderProjectSpaces(currentConfig);
    }
    renderSessions([...client.state.sessions.values()], { updateState: false });
  });
  wrapper.appendChild(trigger);

  if (openSessionMenuId === session.id) {
    const menu = document.createElement('div');
    menu.className = 'session-menu';
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.textContent = '编辑标题';
    edit.addEventListener('click', (event) => {
      event.stopPropagation();
      openSessionMenuId = '';
      editSessionTitle(session).then(afterAction).catch(displayError);
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'danger';
    remove.textContent = '删除';
    remove.addEventListener('click', (event) => {
      event.stopPropagation();
      openSessionMenuId = '';
      deleteSession(session).then(afterAction).catch(displayError);
    });
    menu.appendChild(edit);
    menu.appendChild(remove);
    wrapper.appendChild(menu);
  }
  return wrapper;
}

function renderProjectSpaces(config: ResolvedGatewayConfig): void {
  elements.projectList.textContent = '';
  const entries = Object.entries(config.workProjects).sort(([left], [right]) => left.localeCompare(right));
  const sessions = [...client.state.sessions.values()];
  if (entries.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'project-empty';
    empty.textContent = '尚未创建项目空间。点击“创建空间”配置工作项目目录。';
    elements.projectList.appendChild(empty);
    return;
  }

  for (const [name, project] of entries) {
    const group = document.createElement('div');
    group.className = 'project-group';

    const button = document.createElement('button');
    button.type = 'button';
    button.className = `project-row${name === config.activeProject ? ' active' : ''}`;
    button.title = `${name}\n${project.rootDir}`;

    const icon = document.createElement('span');
    icon.className = 'project-row-icon';
    icon.textContent = '▣';
    button.appendChild(icon);

    const copy = document.createElement('span');
    copy.className = 'project-row-copy';
    appendTextNode(copy, 'project-row-title', name);
    appendTextNode(copy, 'project-row-meta', compactPath(project.rootDir));
    button.appendChild(copy);

    button.addEventListener('click', () => {
      switchWorkProject(name).catch(displayError);
    });
    group.appendChild(button);

    const projectSessions = sessions
      .filter((session) => sessionProjectName(session, config) === name)
      .sort((left, right) => right.updatedAt - left.updatedAt)
      .slice(0, 8);
    if (projectSessions.length > 0) {
      const sessionList = document.createElement('div');
      sessionList.className = 'project-session-list';
      for (const session of projectSessions) {
        const entry = document.createElement('div');
        entry.className = `project-session-entry${input('sessionId').value.trim() === session.id ? ' active' : ''}`;
        const sessionButton = document.createElement('button');
        sessionButton.type = 'button';
        sessionButton.className = `project-session-row${input('sessionId').value.trim() === session.id ? ' active' : ''}`;
        sessionButton.title = `${sessionSidebarTitle(session)}\n${session.id}`;
        const title = document.createElement('span');
        title.className = 'project-session-title';
        title.textContent = sessionSidebarTitle(session);
        const age = document.createElement('span');
        age.className = 'project-session-age';
        age.textContent = formatRelativeTime(session.updatedAt);
        sessionButton.appendChild(title);
        sessionButton.appendChild(age);
        sessionButton.addEventListener('click', async (event) => {
          event.stopPropagation();
          if (name !== currentConfig?.activeProject) {
            const updated = await client.updateConfig({ activeProject: name });
            currentConfig = updated;
            elements.configView.textContent = JSON.stringify(updated, null, 2);
            syncSetupForm(updated);
            updateActiveProjectHeader(updated);
            renderAgents(updated);
            updateNavigationAvailability();
          }
          await loadSession(session.id);
          if (currentConfig) {
            renderProjectSpaces(currentConfig);
          }
        });
        entry.appendChild(sessionButton);
        entry.appendChild(createSessionMenu(session));
        sessionList.appendChild(entry);
      }
      group.appendChild(sessionList);
    }

    elements.projectList.appendChild(group);
  }
}

function updateActiveProjectHeader(config: ResolvedGatewayConfig): void {
  const activeName = config.activeProject || config.activeWorkProject?.name || '未配置';
  elements.activeProjectTitle.textContent = activeName === '未配置'
    ? '未选择项目空间'
    : `${activeName}`;
  elements.activeProjectSubtitle.textContent = config.activeWorkProject
    ? compactPath(config.activeWorkProject.rootDir)
    : '创建或选择项目空间后开始对话和发布任务。';
  elements.settingsActiveProject.textContent = config.activeWorkProject
    ? `当前项目空间：${activeName}`
    : '当前项目空间：未配置';
}

function startNewChat(): void {
  client.state.resetActiveSession();
  input('sessionId').value = '';
  textarea('prompt').value = '';
  elements.transcript.textContent = '';
  streamBubbles.clear();
  selectedRawEventsRunId = '';
  selectedInspectorRunId = '';
  elements.rawEvents.textContent = '';
  elements.runFilePreview.textContent = '选择文件查看路径与变更摘要。';
  renderRunInspector('');
  if (currentConfig) {
    renderProjectSpaces(currentConfig);
  }
  setStatus(isWorkspaceReady() ? 'ready' : 'needs setup', isWorkspaceReady() ? 'ready' : 'error');
  activateView('chat');
  textarea('prompt').focus();
}

function prepareNewProjectForm(): void {
  const count = Object.keys(currentConfig?.workProjects ?? {}).length;
  const suggestedProject = count === 0 ? 'default' : `project-${count + 1}`;
  input('setupProjectId').value = suggestedProject;
  input('setupRootDir').value = `.testspec/workspaces/${suggestedProject}`;
  activateView('setup');
}

async function switchWorkProject(projectName: string): Promise<void> {
  if (!currentConfig?.workProjects[projectName]) {
    return;
  }
  if (projectName === currentConfig.activeProject) {
    activateView('chat');
    return;
  }
  const config = await client.updateConfig({ activeProject: projectName });
  currentConfig = config;
  elements.configView.textContent = JSON.stringify(config, null, 2);
  syncSetupForm(config);
  renderProjectSpaces(config);
  updateActiveProjectHeader(config);
  renderAgents(config);
  updateNavigationAvailability();
  startNewChat();
}

function activateSettingsPanel(view: string): void {
  for (const tab of Array.from(document.querySelectorAll<HTMLElement>('.settings-tab'))) {
    tab.classList.toggle('active', tab.dataset.settingsView === view);
  }
  for (const panel of Array.from(document.querySelectorAll<HTMLElement>('.settings-panel'))) {
    panel.classList.toggle('active', panel.dataset.settingsPanel === view);
  }
}

function setElementText(id: string, text: string): void {
  elements[id].textContent = text;
}

function openSettings(view = 'team'): void {
  if (!isWorkspaceReady() && view !== 'config') {
    view = 'config';
  }
  activateSettingsPanel(view);
  elements.settingsDrawer.classList.add('open');
  elements.settingsOverlay.classList.add('open');
  elements.settingsDrawer.setAttribute('aria-hidden', 'false');
  elements.settingsOverlay.setAttribute('aria-hidden', 'false');
}

function closeSettings(): void {
  elements.settingsDrawer.classList.remove('open');
  elements.settingsOverlay.classList.remove('open');
  elements.settingsDrawer.setAttribute('aria-hidden', 'true');
  elements.settingsOverlay.setAttribute('aria-hidden', 'true');
}

function openRunInspector(runId = selectedInspectorRunId || client.state.activeRunId || ''): void {
  if (runId) {
    selectedInspectorRunId = runId;
  }
  elements.runInspectorDrawer.classList.add('open');
  elements.runInspectorDrawer.setAttribute('aria-hidden', 'false');
  renderRunInspector();
}

function closeRunInspector(): void {
  elements.runInspectorDrawer.classList.remove('open');
  elements.runInspectorDrawer.setAttribute('aria-hidden', 'true');
}

async function toggleRunInspector(): Promise<void> {
  if (elements.runInspectorDrawer.classList.contains('open')) {
    closeRunInspector();
  } else {
    const runId = selectedInspectorRunId || client.state.activeRunId || '';
    if (runId) {
      await loadRunInspector(runId);
    } else {
      openRunInspector();
    }
  }
}

function formatDuration(startedAt?: number, finishedAt?: number): string {
  if (!startedAt) {
    return '0s';
  }
  const ms = Math.max(0, (finishedAt ?? Date.now()) - startedAt);
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return minutes > 0 ? `${minutes}m ${remainingSeconds}s` : `${remainingSeconds}s`;
}

function formatTimestamp(timestamp?: number): string {
  return timestamp ? new Date(timestamp).toLocaleTimeString('zh-CN', { hour12: false }) : '-';
}

function truncateText(text: string | undefined, maxLength = 160): string {
  if (!text) {
    return '';
  }
  const normalized = text.replace(/\s+/g, ' ').trim();
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength - 1)}…` : normalized;
}

function renderRunInspector(runId = selectedInspectorRunId): void {
  const run = runId ? client.state.runs.get(runId) : undefined;
  const timeline = runId ? client.state.timelineByRun.get(runId) ?? [] : [];
  const fileChanges = runId ? client.state.fileChangesByRun.get(runId) ?? [] : [];
  const recentEvents = runId ? client.state.recentEventsByRun.get(runId) ?? [] : [];
  const rawEvents = runId ? inspectorRawEventsByRun.get(runId) ?? [] : [];
  const agentSummaries = runId ? client.state.agentSummariesByRun.get(runId) ?? [] : [];
  const instanceCount = agentSummaries.reduce((total, item) => total + item.instances.length, 0);
  const activeAgentCount = agentSummaries.filter((item) => item.status === 'queued' || item.status === 'running').length;
  const activeInstanceCount = agentSummaries.reduce((total, item) => total + item.activeInstanceCount, 0);

  elements.runInspectorMeta.textContent = run
    ? `${run.agent} · ${run.id}`
    : '尚未启动任务';
  elements.runInspectorStatus.textContent = run ? translateStatus(run.status) : '等待任务启动';
  elements.runInspectorStatus.className = `inspector-status ${run?.status ?? ''}`;

  renderInspectorStats(run, timeline.length, fileChanges.length, agentSummaries.length, instanceCount, activeAgentCount, activeInstanceCount);
  renderInspectorTimeline(timeline, agentSummaries);
  renderInspectorFiles(fileChanges);
  renderInspectorRecentEvents(recentEvents, rawEvents);
}

function scheduleRunInspectorRender(): void {
  if (scheduledRunInspectorFrame !== undefined) {
    return;
  }
  scheduledRunInspectorFrame = window.requestAnimationFrame(() => {
    scheduledRunInspectorFrame = undefined;
    renderRunInspector();
  });
}

function renderInspectorStats(
  run: ReturnType<typeof client.state.runs.get>,
  timelineCount: number,
  fileCount: number,
  agentCount: number,
  instanceCount: number,
  activeAgentCount: number,
  activeInstanceCount: number
): void {
  elements.runInspectorStats.textContent = '';
  const stats = [
    ['耗时', formatDuration(run?.startedAt ?? run?.createdAt, run?.finishedAt)],
    ['Agent', run?.agent ?? '-'],
    ['事件', String(timelineCount)],
    ['文件', String(fileCount)],
    ['子 Agent', `${activeAgentCount}/${agentCount}`],
    ['活跃实例', `${activeInstanceCount}/${instanceCount}`],
  ];
  for (const [label, value] of stats) {
    const node = document.createElement('div');
    node.className = 'inspector-stat';
    appendTextNode(node, 'inspector-stat-value', value);
    appendTextNode(node, 'inspector-stat-label', label);
    elements.runInspectorStats.appendChild(node);
  }
}

function renderInspectorAgentSummaries(agentSummaries: Array<{
  agentName: string;
  parentAgentNames: string[];
  eventCount: number;
  eventKinds: string[];
  lastEventAt: number;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  activeInstanceCount: number;
  instances: Array<{
    instanceId: string;
    agentName: string;
    parentAgentName?: string;
    status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
    eventCount: number;
    eventKinds: string[];
    startedAt: number;
    lastEventAt: number;
  }>;
}>): HTMLElement {
  const container = document.createElement('div');
  container.className = 'inspector-agent-summary-list';
  if (agentSummaries.length === 0) {
    container.className += ' empty-state';
    container.textContent = '暂无子 agent 活动。';
    return container;
  }
  for (const agent of agentSummaries) {
    const row = document.createElement('details');
    row.className = 'inspector-agent-summary';
    row.open = false;
    const summary = document.createElement('summary');
    appendTextNode(summary, 'inspector-agent-name', agent.agentName);
    appendTextNode(summary, `inspector-agent-state ${agent.status}`, translateStatus(agent.status));
    appendTextNode(summary, 'inspector-agent-meta', `${agent.eventCount} 条事件 · ${agent.instances.length} 个实例`);
    appendTextNode(summary, 'inspector-agent-meta', agent.parentAgentNames.length > 0 ? `父级: ${agent.parentAgentNames.join(', ')}` : '父级: -');
    row.appendChild(summary);

    const meta = document.createElement('div');
    meta.className = 'inspector-agent-meta-row';
    appendTextNode(meta, 'inspector-agent-meta', `类型: ${agent.eventKinds.join(', ')}`);
    appendTextNode(meta, 'inspector-agent-meta', `最新: ${formatTimestamp(agent.lastEventAt)}`);
    row.appendChild(meta);

    const instanceList = document.createElement('div');
    instanceList.className = 'inspector-agent-instance-list';
    for (const instance of agent.instances) {
      const instanceRow = document.createElement('div');
      instanceRow.className = 'inspector-agent-instance';
      appendTextNode(instanceRow, 'inspector-agent-instance-id', instance.instanceId);
      appendTextNode(instanceRow, `inspector-agent-state ${instance.status}`, translateStatus(instance.status));
      appendTextNode(instanceRow, 'inspector-agent-meta', `${instance.eventCount} 条事件 · ${formatTimestamp(instance.startedAt)} → ${formatTimestamp(instance.lastEventAt)}`);
      appendTextNode(instanceRow, 'inspector-agent-meta', instance.parentAgentName ? `父级: ${instance.parentAgentName}` : '父级: -');
      appendTextNode(instanceRow, 'inspector-agent-meta', `类型: ${instance.eventKinds.join(', ')}`);
      instanceList.appendChild(instanceRow);
    }
    row.appendChild(instanceList);
    container.appendChild(row);
  }
  return container;
}

function renderInspectorTimeline(timeline: Array<{
  id: string;
  agentName: string;
  parentAgentName?: string;
  kind: string;
  title: string;
  content?: string;
  status?: string;
  createdAt: number;
}>, agentSummaries: Array<{
  agentName: string;
  parentAgentNames: string[];
  eventCount: number;
  eventKinds: string[];
  lastEventAt: number;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  activeInstanceCount: number;
  instances: Array<{
    instanceId: string;
    agentName: string;
    parentAgentName?: string;
    status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
    eventCount: number;
    eventKinds: string[];
    startedAt: number;
    lastEventAt: number;
  }>;
}>): void {
  elements.runInspectorTimeline.textContent = '';
  if (timeline.length === 0) {
    elements.runInspectorTimeline.className = 'inspector-timeline empty-state';
    elements.runInspectorTimeline.textContent = '暂无 agent 活动。';
    return;
  }
  elements.runInspectorTimeline.className = 'inspector-timeline';
  const eventList = document.createElement('div');
  eventList.className = 'inspector-timeline-events';
  if (agentSummaries.length > 0) {
    elements.runInspectorTimeline.appendChild(renderInspectorAgentSummaries(agentSummaries));
  }
  for (const item of timeline.slice(-80).reverse()) {
    const row = document.createElement('div');
    row.className = 'timeline-row';
    const head = document.createElement('div');
    head.className = 'timeline-head';
    appendTextNode(head, 'timeline-title', item.title);
    appendTextNode(head, 'timeline-kind', item.status ?? item.kind);
    row.appendChild(head);
    appendTextNode(
      row,
      'timeline-agent',
      `${item.agentName}${item.parentAgentName ? ` ← ${item.parentAgentName}` : ''} · ${formatTimestamp(item.createdAt)}`
    );
    const content = truncateText(item.content);
    if (content) {
      appendTextNode(row, 'timeline-content', content);
    }
    eventList.appendChild(row);
  }
  elements.runInspectorTimeline.appendChild(eventList);
}

function renderInspectorFiles(fileChanges: GatewayFileChangeRecord[]): void {
  elements.runInspectorFiles.textContent = '';
  if (fileChanges.length === 0) {
    elements.runInspectorFiles.className = 'inspector-files empty-state';
    elements.runInspectorFiles.textContent = '暂无文件变更。';
    return;
  }
  elements.runInspectorFiles.className = 'inspector-files';
  for (const change of [...fileChanges].sort((left, right) => right.updatedAt - left.updatedAt)) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'file-change-row';
    const head = document.createElement('div');
    head.className = 'file-change-head';
    appendTextNode(head, 'file-change-path', change.path);
    appendTextNode(head, `file-change-kind ${change.changeKind}`, change.changeKind);
    row.appendChild(head);
    const counts = [
      change.additions !== undefined ? `+${change.additions}` : '',
      change.deletions !== undefined ? `-${change.deletions}` : '',
      change.isBinary ? 'binary' : '',
      formatTimestamp(change.updatedAt),
    ].filter(Boolean).join(' · ');
    appendTextNode(row, 'file-change-meta', counts);
    row.addEventListener('click', () => {
      renderFilePreview(change).catch(displayError);
    });
    elements.runInspectorFiles.appendChild(row);
  }
}

async function renderFilePreview(change: GatewayFileChangeRecord): Promise<void> {
  const summary = [
    `${change.changeKind.toUpperCase()} ${change.path}`,
    change.absolutePath,
    `updated: ${new Date(change.updatedAt).toLocaleString('zh-CN')}`,
    change.size !== undefined ? `size: ${change.size} bytes` : '',
    change.additions !== undefined || change.deletions !== undefined
      ? `diff: +${change.additions ?? 0} -${change.deletions ?? 0}`
      : '',
    change.isBinary ? 'binary file' : '',
  ].filter(Boolean);

  if (change.changeKind === 'deleted') {
    elements.runFilePreview.textContent = [...summary, '', '文件已删除，无法预览内容。'].join('\n');
    return;
  }

  const preview = await client.readFilePreview(change.absolutePath);
  if (preview.binary) {
    elements.runFilePreview.textContent = [...summary, '', '二进制文件不显示内容预览。'].join('\n');
    return;
  }
  elements.runFilePreview.textContent = [
    ...summary,
    preview.truncated ? 'preview: first 128KB (truncated)' : 'preview:',
    '',
    preview.content || '(empty file)',
  ].join('\n');
}

function renderInspectorRecentEvents(recentEvents: RuntimeEvent[], rawEvents: GatewayRawEventRecord[]): void {
  const source = recentEvents.length > 0
    ? recentEvents.slice(-8)
    : rawEvents.slice(-8).map(normalizeRawEventForInspector);
  elements.runInspectorRecentEvents.textContent = source.length > 0
    ? source.map((event) => JSON.stringify(event, null, 2)).join('\n\n')
    : '暂无运行事件。';
}

function normalizeRawEventForInspector(record: GatewayRawEventRecord): RuntimeEvent {
  return {
    type: 'stream.event',
    runId: record.runId,
    sessionId: record.sessionId,
    event: {
      rawEventId: record.id ?? 0,
      eventType: record.eventType,
      eventData: record.eventData,
      createdAt: record.createdAt,
    },
    createdAt: record.createdAt,
  };
}

function formatAgentArgsSummary(args: ResolvedGatewayConfig['agents'][string]['args']): string {
  if (!args || Object.keys(args).length === 0) {
    return '参数: 使用全局默认';
  }
  const parts = [
    args.model ? `模型 ${args.model}` : '',
    args.permissionMode ? `权限 ${args.permissionMode}` : '',
    args.effort ? `强度 ${args.effort}` : '',
    args.extraArgs && args.extraArgs.length > 0 ? `附加参数 ${args.extraArgs.join(' ')}` : '',
  ].filter(Boolean);
  return parts.length > 0 ? `参数: ${parts.join(' | ')}` : '参数: 使用全局默认';
}

function syncAgentArgsForm(args: ResolvedGatewayConfig['agents'][string]['args']): void {
  input('agentModel').value = args?.model ?? '';
  select('agentPermissionMode').value = args?.permissionMode ?? '';
  select('agentEffort').value = args?.effort ?? '';
  textarea('agentExtraArgs').value = args?.extraArgs?.join('\n') ?? '';
}

function readAgentArgsForm(): NonNullable<ResolvedGatewayConfig['agents'][string]['args']> {
  const args: NonNullable<ResolvedGatewayConfig['agents'][string]['args']> = {};
  const model = input('agentModel').value.trim();
  const permissionMode = select('agentPermissionMode').value.trim();
  const effort = select('agentEffort').value.trim();
  const extraArgs = parseList(textarea('agentExtraArgs').value);
  if (model) {
    args.model = model;
  }
  if (permissionMode) {
    args.permissionMode = permissionMode as NonNullable<typeof args.permissionMode>;
  }
  if (effort) {
    args.effort = effort as NonNullable<typeof args.effort>;
  }
  if (extraArgs.length > 0) {
    args.extraArgs = extraArgs;
  }
  return args;
}

function renderAgents(config: ResolvedGatewayConfig): void {
  currentConfig = config;
  const agentSelect = select('agent');
  agentSelect.textContent = '';
  for (const agent of getAgentViews(config)) {
    const option = document.createElement('option');
    option.value = agent.name;
    option.textContent = agent.master ? `${agent.name} (主调度智能体)` : agent.name;
    option.selected = agent.master;
    agentSelect.appendChild(option);
  }
  const goalLeader = select('goalLeader');
  goalLeader.textContent = '';
  for (const agent of getAgentViews(config)) {
    const option = document.createElement('option');
    option.value = agent.name;
    option.textContent = agent.master ? `${agent.name} (主调度)` : agent.name;
    option.selected = agent.master;
    goalLeader.appendChild(option);
  }
  renderAgentConfig(config);
  renderTeamAvailableAgents(config);
  renderTeamConfig(config);
}

function syncSetupForm(config: ResolvedGatewayConfig): void {
  input('setupProjectId').value = config.activeProject ?? 'default';
  input('setupRootDir').value = config.activeWorkProject?.rootDir ?? config.workspace.sharedDir;
}

function currentPromptAgentId(config: ResolvedGatewayConfig = currentConfig as ResolvedGatewayConfig): string {
  return config.masterAgent;
}

function getCurrentPromptDocumentPath(config: ResolvedGatewayConfig = currentConfig as ResolvedGatewayConfig): string {
  const agent = config.agents[currentPromptAgentId(config)];
  return agent ? agent.prompt : '';
}

function isWorkspaceReady(): boolean {
  return currentConfig?.workspace.sharedDirConfigured === true;
}

function updateNavigationAvailability(): void {
  const ready = isWorkspaceReady();
  for (const button of Array.from(document.querySelectorAll<HTMLButtonElement>('.sidebar-action[data-view]'))) {
    const view = button.dataset.view ?? '';
    const allowed = ready || view === 'setup';
    button.disabled = !allowed;
    button.classList.toggle('disabled', !allowed);
  }
  (elements.projectNewChat as HTMLButtonElement).disabled = !ready;
  (elements.focusTaskComposer as HTMLButtonElement).disabled = !ready;
  (elements.composer as HTMLFormElement).classList.toggle('disabled', !ready);
}

function setAgentNameEditable(editable: boolean): void {
  input('agentName').readOnly = !editable;
  input('agentName').classList.toggle('readonly', !editable);
}

function clearAgentForm(): void {
  input('agentName').value = '';
  input('agentDescription').value = '';
  input('agentPromptPath').value = '';
  textarea('agentPromptContent').value = '';
  syncAgentArgsForm(undefined);
  textarea('agentSkills').value = '';
  textarea('agentImportSkills').value = '';
  input('agentMaster').checked = false;
  elements.agentSkillDetails.textContent = '';
  elements.agentSkillDetails.className = 'skill-detail-list empty-state';
  elements.agentSkillDetails.textContent = '此智能体未绑定专属技能。';
}

function startNewAgentEdit(): void {
  isCreatingAgent = true;
  editingAgentId = '';
  clearAgentForm();
  setAgentNameEditable(true);
  input('agentName').focus();
}

async function selectAgentForEdit(name: string): Promise<void> {
  if (!currentConfig?.agents[name]) {
    return;
  }
  isCreatingAgent = false;
  editingAgentId = name;
  const agent = currentConfig.agents[name];
  input('agentName').value = name;
  setAgentNameEditable(false);
  input('agentDescription').value = agent.description;
  input('agentPromptPath').value = agent.prompt;
  syncAgentArgsForm(agent.args);
  textarea('agentSkills').value = agent.skills.join('\n');
  textarea('agentImportSkills').value = '';
  input('agentMaster').checked = name === currentConfig.masterAgent;
  try {
    const promptDoc = await client.getPrompt(name);
    textarea('agentPromptContent').value = promptDoc.content ?? '';
  } catch (error) {
    textarea('agentPromptContent').value = '';
    displayError(error);
  }
  renderAgentSkillDetails(agent.skills).catch(displayError);
}

async function loadTeamPromptContent(agentName: string): Promise<void> {
  if (!currentConfig?.agents[agentName]) {
    textarea('teamSystemPromptContent').value = '';
    return;
  }
  try {
    const promptDoc = await client.getPrompt(agentName);
    textarea('teamSystemPromptContent').value = promptDoc.content ?? '';
    currentPromptPath = promptDoc.path ?? '';
  } catch (error) {
    textarea('teamSystemPromptContent').value = '';
    displayError(error);
  }
}

function collectCurrentTeamAgentIds(config: ResolvedGatewayConfig): string[] {
  return Object.keys(config.agents).filter((agentName) => agentName !== config.masterAgent).sort((left, right) => left.localeCompare(right));
}

function getCurrentTeamResponsibilities(config: ResolvedGatewayConfig): Array<{ agentName: string; description: string; promptPath: string; skills: string[] }> {
  return collectCurrentTeamAgentIds(config).map((agentName) => {
    const agent = config.agents[agentName];
    return {
      agentName,
      description: agent.description,
      promptPath: agent.prompt,
      skills: [...agent.skills],
    };
  });
}

function renderAgentConfig(config: ResolvedGatewayConfig): void {
  elements.agentsConfig.textContent = '';
  const agents = getAgentViews(config);
  for (const agent of agents) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'agent-row';
    appendTextNode(button, 'row-title', `${agent.master ? '[主] ' : ''}${agent.name}`);
    appendTextNode(button, 'row-description', agent.description);
    appendTextNode(button, 'row-meta', `生成工作目录: ${agent.resolvedCwd ?? ''}`);
    appendTextNode(button, 'row-meta', formatAgentArgsSummary(agent.args));
    appendSkillChips(button, agent.skills, '共享技能');
    button.addEventListener('click', () => {
      selectAgentForEdit(agent.name).catch(displayError);
    });
    elements.agentsConfig.appendChild(button);
  }
  if (agents.length > 0 && !isCreatingAgent && !editingAgentId) {
    selectAgentForEdit(config.masterAgent).catch(displayError);
  }
}

function renderTeamResponsibilities(responsibilities: Array<{ agentName: string; description: string; promptPath: string; skills: string[] }>): void {
  elements.teamResponsibilities.textContent = '';
  if (responsibilities.length === 0) {
    elements.teamResponsibilities.className = 'responsibility-list empty-state';
    elements.teamResponsibilities.textContent = '暂无职责注册。';
    return;
  }
  elements.teamResponsibilities.className = 'responsibility-list';
  for (const responsibility of responsibilities) {
    const row = document.createElement('div');
    row.className = 'responsibility-item';
    appendTextNode(row, 'responsibility-title', responsibility.agentName);
    appendTextNode(row, 'responsibility-meta', responsibility.description);
    appendTextNode(row, 'responsibility-meta', `提示词: ${responsibility.promptPath}`);
    appendSkillChips(row, responsibility.skills, '无技能');
    elements.teamResponsibilities.appendChild(row);
  }
}

function renderTeamInsertedAgents(config: ResolvedGatewayConfig): void {
  elements.teamInsertedAgents.textContent = '';
  const agents = collectCurrentTeamAgentIds(config);
  if (agents.length === 0) {
    elements.teamInsertedAgents.className = 'team-inserted-list empty-state';
    elements.teamInsertedAgents.textContent = '暂无插入的子 agent。';
    return;
  }
  elements.teamInsertedAgents.className = 'team-inserted-list';
  for (const agentName of agents) {
    const agent = config.agents[agentName];
    const row = document.createElement('div');
    row.className = 'team-inserted-item';
    appendTextNode(row, 'responsibility-title', agentName);
    appendTextNode(row, 'responsibility-meta', agent.description);
    appendTextNode(row, 'responsibility-meta', `提示词: ${agent.prompt}`);
    appendSkillChips(row, agent.skills, '无技能');
    const actions = document.createElement('div');
    actions.className = 'team-inserted-actions';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'secondary compact';
    remove.textContent = '移除';
    remove.addEventListener('click', async () => {
      try {
        const updated = await client.removeAgent(agentName);
        await refreshConfig();
        elements.configView.textContent = JSON.stringify(updated, null, 2);
        setStatus('saved', 'ready');
      } catch (error) {
        displayError(error);
      }
    });
    actions.appendChild(remove);
    row.appendChild(actions);
    elements.teamInsertedAgents.appendChild(row);
  }
}

function renderTeamConfig(config: ResolvedGatewayConfig): void {
  const responsibilities = getCurrentTeamResponsibilities(config);
  setElementText('teamMasterAgentName', config.masterAgent);
  setElementText('teamSystemPromptPath', getCurrentPromptDocumentPath(config) || '-');
  setElementText('teamRegisteredResponsibilities', String(responsibilities.length));
  input('teamMasterAgent').value = config.masterAgent;
  input('teamSystemPromptPathInput').value = getCurrentPromptDocumentPath(config);
  loadTeamPromptContent(config.masterAgent).catch(displayError);
  renderTeamResponsibilities(responsibilities);
  renderTeamInsertedAgents(config);
}

function renderTeamAvailableAgents(config: ResolvedGatewayConfig): void {
  elements.teamAvailableAgents.textContent = '';
  for (const template of getAgentTemplateViews(config)) {
    const row = document.createElement('div');
    row.className = 'template-row';

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'agent-row';
    appendTextNode(button, 'row-title', `${template.configured ? '[已插入] ' : ''}${template.name}`);
    appendTextNode(button, 'row-description', template.description);
    appendSkillChips(button, template.skills, '无默认技能');

    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'secondary';
    add.textContent = template.configured ? '已插入' : '插入团队';
    add.disabled = template.configured;
    add.addEventListener('click', async () => {
      try {
        const updated = await client.addAgentFromTemplate({
          templateName: template.name,
        });
        elements.configView.textContent = JSON.stringify(updated, null, 2);
        await refreshConfig();
        setStatus('saved', 'ready');
      } catch (error) {
        displayError(error);
      }
    });

    row.appendChild(button);
    row.appendChild(add);
    elements.teamAvailableAgents.appendChild(row);
  }
  if (getAgentTemplateViews(config).length === 0) {
    elements.teamAvailableAgents.className = 'agent-list empty-state';
    elements.teamAvailableAgents.textContent = '暂无可用子 agent 模板。';
  } else {
    elements.teamAvailableAgents.className = 'agent-list';
  }
}

async function renderAgentSkillDetails(skillIds: string[]): Promise<void> {
  const requestId = ++skillDetailsRequestId;
  const uniqueSkillIds = [...new Set(skillIds.map((id) => id.trim()).filter(Boolean))];
  elements.agentSkillDetails.textContent = '';

  if (uniqueSkillIds.length === 0) {
    elements.agentSkillDetails.className = 'skill-detail-list empty-state';
    elements.agentSkillDetails.textContent = '此智能体未绑定专属技能。运行时会使用共享 TestSpec 技能。';
    return;
  }

  elements.agentSkillDetails.className = 'skill-detail-list';
  appendTextNode(elements.agentSkillDetails, 'row-meta', '正在加载绑定技能内容...');

  const loaded = await Promise.all(uniqueSkillIds.map(async (skillId) => {
    try {
      return {
        skillId,
        document: await client.getSkill(skillId),
        error: '',
      };
    } catch (error) {
      return {
        skillId,
        document: null,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }));

  if (requestId !== skillDetailsRequestId) {
    return;
  }

  elements.agentSkillDetails.textContent = '';
  for (const item of loaded) {
    const detail = document.createElement('details');
    detail.className = 'skill-detail';

    const summary = document.createElement('summary');
    summary.textContent = item.document
      ? `${item.document.id} (${item.document.source})`
      : `${item.skillId} (无法加载)`;
    if (item.document?.path) {
      appendTextNode(summary, 'skill-detail-path', item.document.path);
    }
    detail.appendChild(summary);

    const body = document.createElement('pre');
    body.className = 'skill-detail-body';
    body.textContent = item.document?.content ?? item.error;
    detail.appendChild(body);

    if (item.document) {
      const actions = document.createElement('div');
      actions.className = 'skill-detail-actions';
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'secondary compact';
      open.textContent = '在技能编辑器中打开';
      open.addEventListener('click', () => {
        input('skillId').value = item.document?.id ?? item.skillId;
        textarea('skillContent').value = item.document?.content ?? '';
        openSettings('skills');
      });
      actions.appendChild(open);
      detail.appendChild(actions);
    }

    elements.agentSkillDetails.appendChild(detail);
  }
}

function renderSessions(sessions: GatewaySessionRecord[], options: { updateState?: boolean } = {}): void {
  elements.sessions.textContent = '';
  if (options.updateState !== false) {
    client.state.setSessions(sessions);
  }
  for (const session of sessions) {
    const row = document.createElement('div');
    row.className = 'session-row';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'session';
    const title = document.createElement('span');
    title.className = 'session-id';
    title.textContent = sessionSidebarTitle(session);
    const meta = document.createElement('span');
    meta.className = 'session-meta';
    meta.textContent = `${translateStatus(session.status)} — ${session.agent} — ${session.id}`;
    button.appendChild(title);
    button.appendChild(meta);
    button.addEventListener('click', () => loadSession(session.id).catch(displayError));
    row.appendChild(button);
    row.appendChild(createSessionMenu(session));
    elements.sessions.appendChild(row);
  }
}

async function loadRawEvents(runId: string): Promise<void> {
  selectedRawEventsRunId = runId;
  const events = await client.listRawEvents({ runId });
  elements.rawEvents.textContent = JSON.stringify(events, null, 2);
  inspectorRawEventsByRun.set(runId, events);
  client.state.setRawEvents(events, { agent: client.state.runs.get(runId)?.agent });
  renderRunInspector(runId);
}

async function loadRunInspector(runId: string): Promise<void> {
  selectedInspectorRunId = runId;
  const [run, events, fileChanges, rawEvents] = await Promise.all([
    client.getRun(runId),
    client.listRunEvents(runId),
    client.listRunFileChanges(runId),
    client.listRawEvents({ runId }),
  ]);
  if (run) {
    client.state.setRuns([run]);
  }
  client.state.setAgentEvents(runId, events);
  client.state.setFileChanges(runId, fileChanges);
  inspectorRawEventsByRun.set(runId, rawEvents);
  client.state.setRawEvents(rawEvents, { agent: run?.agent });
  openRunInspector(runId);
}

function renderRuns(runs: GatewayRunRecord[]): void {
  client.state.setRuns(runs);
  elements.runs.textContent = '';
  if (runs.length === 0) {
    selectedRawEventsRunId = '';
    selectedInspectorRunId = '';
    elements.rawEvents.textContent = '';
    return;
  }
  for (const run of runs) {
    const started = run.startedAt ? new Date(run.startedAt).toLocaleString('zh-CN') : '未启动';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'run-row';
    appendTextNode(button, 'row-title', `${run.id}  [${translateStatus(run.status)}]  ${run.agent}`);
    appendTextNode(button, 'row-meta', `工作目录: ${run.cwd} | 启动: ${started}${run.error ? ` | 错误: ${run.error}` : ''}`);
    button.addEventListener('click', () => loadRunInspector(run.id).catch(displayError));
    elements.runs.appendChild(button);
  }
  const selectedStillVisible = runs.some((run) => run.id === selectedRawEventsRunId);
  if (!selectedStillVisible) {
    loadRawEvents(runs[runs.length - 1].id).catch(displayError);
  }
  const inspectorRunStillVisible = runs.some((run) => run.id === selectedInspectorRunId);
  if (!inspectorRunStillVisible) {
    selectedInspectorRunId = runs[runs.length - 1].id;
  }
}

function renderAgentEvents(events: GatewayAgentEventRecord[]): void {
  elements.agentEvents.textContent = events.map((event) => {
    const head = `[${event.agentName}] ${translateEventKind(event.eventKind)}`;
    return event.content ? `${head}: ${event.content}` : head;
  }).join('\n');
}

async function refreshSessions(): Promise<void> {
  const sessions = await client.listSessions(50);
  client.state.setSessions(sessions);
  await refreshSidebarSessionTitles(sessions);
  renderSessions(sessions, { updateState: false });
  if (currentConfig) {
    renderProjectSpaces(currentConfig);
  }
}

async function refreshConfig(): Promise<void> {
  const config = await client.getEffectiveConfig();
  currentConfig = config;
  elements.projectRoot.textContent = config.projectRoot;
  elements.configView.textContent = JSON.stringify(config, null, 2);
  input('configActiveProject').value = config.activeProject ?? 'default';
  input('configWorkProjectRoot').value = config.activeWorkProject?.rootDir ?? config.workspace.sharedDir;
  textarea('configAddDirs').value = config.workspace.addDirs.join('\n');
  input('configDataDir').value = config.server.dataDir;
  input('configClaudeExecutable').value = config.claude.executable;
  input('configModel').value = config.claude.defaultArgs.model ?? '';
  select('configPermissionMode').value = config.claude.defaultArgs.permissionMode;
  input('configEnforceReview').checked = config.orchestration.enforceReview;
  input('configReviewerAgent').value = config.orchestration.reviewerAgent;
  input('configPassPattern').value = config.orchestration.passPattern;
  input('configRequireFinalReview').checked = config.orchestration.requireFinalReview;
  input('configAutoResume').checked = config.orchestration.autoResume;
  input('configMaxParallelAgents').value = String(config.orchestration.maxParallelAgents);
  input('configMaxAttemptsPerStep').value = String(config.orchestration.maxAttemptsPerStep);
  input('configMaxPlanRevisions').value = String(config.orchestration.maxPlanRevisions);
  input('teamMasterAgent').value = config.masterAgent;
  setElementText('teamMasterAgentName', config.masterAgent);
  input('teamSystemPromptPathInput').value = getCurrentPromptDocumentPath(config);
  setElementText('teamSystemPromptPath', getCurrentPromptDocumentPath(config) || '-');
  try {
    const promptDoc = await client.getPrompt(config.masterAgent);
    currentPromptPath = promptDoc.path ?? '';
    textarea('teamSystemPromptContent').value = promptDoc.content;
  } catch (error) {
    currentPromptPath = '';
    textarea('teamSystemPromptContent').value = '';
    displayError(error);
  }
  const responsibilities = getCurrentTeamResponsibilities(config);
  setElementText('teamRegisteredResponsibilities', String(responsibilities.length));
  renderTeamResponsibilities(responsibilities);
  renderTeamInsertedAgents(config);
  syncSetupForm(config);
  renderProjectSpaces(config);
  updateActiveProjectHeader(config);
  renderAgents(config);
  updateNavigationAvailability();
}

async function refreshSkills(): Promise<void> {
  const skills = await client.listSkills();
  elements.skillList.textContent = '';
  for (const skill of skills) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'skill-row';
    appendTextNode(button, 'row-title', `${skill.id} (${skill.source})`);
    appendTextNode(button, 'row-meta', skill.path);
    button.addEventListener('click', async () => {
      input('skillId').value = skill.id;
      const document = await client.getSkill(skill.id);
      textarea('skillContent').value = document.content ?? '';
    });
    elements.skillList.appendChild(button);
  }
}

async function loadSession(sessionId: string): Promise<void> {
  input('sessionId').value = sessionId;
  const [messages, events, runs] = await Promise.all([
    client.getSessionMessages(sessionId),
    client.listSessionAgentEvents(sessionId),
    client.listRuns(sessionId),
  ]);
  const visibleMessages = visibleTranscriptMessages(messages, runs);
  client.state.setMessages(sessionId, visibleMessages);
  elements.transcript.textContent = '';
  streamBubbles.clear();
  for (const message of visibleMessages) {
    const role = message.role === 'system' ? 'assistant' : message.role;
    appendMessage(role, message.content, {
      label: role === 'assistant'
        ? historicalAssistantLabel(message, events)
        : undefined,
    });
  }
  renderAgentEvents(events);
  renderRuns(runs);
  if (currentConfig) {
    renderProjectSpaces(currentConfig);
  }
  activateView('chat');
  closeSettings();
}

function openGoalDrawer(): void {
  elements.goalDrawer.classList.add('open');
  elements.goalDrawer.setAttribute('aria-hidden', 'false');
  refreshGoals().catch(displayError);
}

function closeGoalDrawer(): void {
  elements.goalDrawer.classList.remove('open');
  elements.goalDrawer.setAttribute('aria-hidden', 'true');
}

function scheduleGoalRefresh(goalId?: string): void {
  if (goalId) selectedGoalId = goalId;
  if (scheduledGoalRefresh !== undefined) return;
  scheduledGoalRefresh = window.setTimeout(() => {
    scheduledGoalRefresh = undefined;
    refreshGoals().catch(displayError);
  }, 120);
}

async function refreshGoals(): Promise<void> {
  const goals = await client.listGoals();
  if (selectedGoalId && !goals.some((goal) => goal.id === selectedGoalId)) selectedGoalId = '';
  if (!selectedGoalId && goals.length > 0) selectedGoalId = goals[0].id;
  renderGoalList(goals);
  if (selectedGoalId) renderGoalSnapshot(await client.getGoalSnapshot(selectedGoalId));
  else renderEmptyGoalDetail();
}

function renderGoalList(goals: OrchestrationGoalRecord[]): void {
  elements.goalList.textContent = '';
  if (goals.length === 0) {
    elements.goalList.className = 'goal-list empty-state';
    elements.goalList.textContent = '暂无目标。';
    return;
  }
  elements.goalList.className = 'goal-list';
  for (const goal of goals) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `goal-list-row${goal.id === selectedGoalId ? ' active' : ''}`;
    appendTextNode(row, 'goal-record-title', truncateText(goal.objective, 70));
    appendTextNode(row, 'goal-list-meta', `${translateStatus(goal.status)} · ${goal.phase} · r${goal.planRevision}`);
    row.addEventListener('click', () => {
      selectedGoalId = goal.id;
      refreshGoals().catch(displayError);
    });
    elements.goalList.appendChild(row);
  }
}

function renderGoalSnapshot(snapshot: GoalSnapshot): void {
  const { goal } = snapshot;
  elements.goalSummary.textContent = '';
  elements.goalSummary.className = 'goal-summary';
  appendTextNode(elements.goalSummary, 'goal-summary-title', goal.objective);
  appendTextNode(elements.goalSummary, 'goal-summary-meta',
    `${translateStatus(goal.status)} · 阶段 ${goal.phase} · 计划 r${goal.planRevision} · 循环 ${goal.loopCount}/${goal.maxLoops}`);
  appendTextNode(elements.goalSummary, 'goal-summary-meta', `Leader: ${goal.leaderAgent} · ${goal.id}`);
  renderGoalRecords(elements.goalSteps, snapshot.steps.map((step) => ({
    title: `${step.id} · ${step.agent}`,
    meta: `${translateStatus(step.status)} · ${step.phase} · 尝试 ${snapshot.attempts.filter((attempt) => attempt.stepId === step.id).length} · ${step.objective}`,
  })), '暂无步骤。');
  renderGoalRecords(elements.goalGates, snapshot.gates.map((gate) => ({
    title: `${gate.gate} · ${gate.decision.toUpperCase()}`,
    meta: `${gate.reviewerAgent ?? '系统'} · r${gate.planRevision} · ${gate.reason ?? '无说明'}`,
  })), '暂无门禁。');
  renderGoalRecords(elements.goalFindings, snapshot.findings.map((finding) => ({
    title: `${finding.severity.toUpperCase()} · ${finding.title}`,
    meta: `${finding.status} · ${finding.sourceAgent}${finding.targetStepId ? ` → ${finding.targetStepId}` : ''} · ${finding.details}`,
  })), '暂无 finding。');
  const terminal = ['completed', 'cancelled'].includes(goal.status);
  (elements.startGoal as HTMLButtonElement).disabled = goal.status !== 'draft';
  (elements.pauseGoal as HTMLButtonElement).disabled = !['planning', 'running', 'reworking', 'final_review'].includes(goal.status);
  (elements.resumeGoal as HTMLButtonElement).disabled = !['paused', 'blocked', 'failed'].includes(goal.status);
  (elements.advanceGoal as HTMLButtonElement).disabled = terminal || ['paused', 'waiting_input', 'blocked'].includes(goal.status);
  (elements.cancelGoal as HTMLButtonElement).disabled = terminal;
}

function renderGoalRecords(container: HTMLElement, records: Array<{ title: string; meta: string }>, empty: string): void {
  container.textContent = '';
  if (records.length === 0) {
    container.className = 'goal-records empty-state';
    container.textContent = empty;
    return;
  }
  container.className = 'goal-records';
  for (const record of records) {
    const row = document.createElement('div');
    row.className = 'goal-record-row';
    appendTextNode(row, 'goal-record-title', record.title);
    appendTextNode(row, 'goal-record-meta', record.meta);
    container.appendChild(row);
  }
}

function renderEmptyGoalDetail(): void {
  elements.goalSummary.className = 'goal-summary empty-state';
  elements.goalSummary.textContent = '选择目标查看状态。';
  renderGoalRecords(elements.goalSteps, [], '暂无步骤。');
  renderGoalRecords(elements.goalGates, [], '暂无门禁。');
  renderGoalRecords(elements.goalFindings, [], '暂无 finding。');
  for (const id of ['startGoal', 'pauseGoal', 'resumeGoal', 'advanceGoal', 'cancelGoal']) {
    (elements[id] as HTMLButtonElement).disabled = true;
  }
}

function handleRuntimeEvent(event: RuntimeEvent): void {
  if (event.orchestrationEvent) {
    scheduleGoalRefresh(event.goalId);
    if (event.type === 'goal.created' || event.type === 'step.started' || event.type.startsWith('gate.')) openGoalDrawer();
    return;
  }
  if (event.type === 'run.queued') {
    input('sessionId').value = event.sessionId || input('sessionId').value;
    selectedInspectorRunId = event.runId || selectedInspectorRunId;
    setStatus('running', 'ready');
    openRunInspector(selectedInspectorRunId);
    return;
  }

  if (event.type === 'run.running') {
    selectedInspectorRunId = event.runId || selectedInspectorRunId;
    setStatus('running', 'ready');
    scheduleRunInspectorRender();
    return;
  }

  if (event.type === 'run.file_changes') {
    selectedInspectorRunId = event.runId || selectedInspectorRunId;
    scheduleRunInspectorRender();
    return;
  }

  if (
    event.type === 'run.completed' ||
    event.type === 'run.failed' ||
    event.type === 'run.cancelled' ||
    event.type === 'run.conflict'
  ) {
    if (event.runId) {
      clearRunStreamBubbles(event.runId);
    }
    setStatus(event.status || 'finished', event.type === 'run.failed' || event.type === 'run.conflict' ? 'error' : 'ready');
    selectedInspectorRunId = event.runId || selectedInspectorRunId;
    if ((event.type === 'run.failed' || event.type === 'run.conflict') && event.error) {
      appendEventLine(`运行失败：${event.error}`);
    }
    scheduleRunInspectorRender();
    refreshSessions().catch(displayError);
    if (event.sessionId) {
      Promise.all([
        client.listSessionAgentEvents(event.sessionId),
        client.listRuns(event.sessionId),
      ]).then(([events, runs]) => {
        renderAgentEvents(events);
        renderRuns(runs);
        if (event.runId) {
          loadRunInspector(event.runId).catch(displayError);
        }
      }).catch(displayError);
    }
    return;
  }

  if (event.type === 'run.cancel.requested') {
    setStatus('cancelling', 'ready');
    scheduleRunInspectorRender();
    return;
  }

  const streams = normalizeRuntimeStreamEvents(event);
  if (streams.length === 0) {
    return;
  }

  for (const stream of streams) {
    const key = streamBubbleKey(event, stream);
    const label = assistantMessageLabel(streamAgentName(event, stream));
    if (stream.kind === 'assistant_delta' && stream.text) {
      let bubble = streamBubbles.get(key);
      if (!bubble) {
        bubble = appendMessage('assistant', '', { label });
        streamBubbles.set(key, bubble);
      } else {
        updateMessageLabel(bubble, label);
      }
      bubble.textContent += stream.text;
      elements.transcript.scrollTop = elements.transcript.scrollHeight;
    } else if (stream.kind === 'assistant_message' && stream.text) {
      const bubble = streamBubbles.get(key);
      if (bubble) {
        updateMessageLabel(bubble, label);
        bubble.textContent = stream.text;
        streamBubbles.delete(key);
      } else {
        appendMessage('assistant', stream.text, { label });
      }
    } else if (stream.kind === 'tool_call') {
      const agentLabel = stream.agentName ? ` · ${stream.agentName}` : '';
      appendEventLine(`[工具调用${agentLabel}] ${stream.title ?? '未知工具'}`);
    }
  }
  scheduleRunInspectorRender();
}

function activateView(view: string): void {
  if (!isWorkspaceReady() && view !== 'setup') {
    view = 'setup';
  }
  for (const button of Array.from(document.querySelectorAll<HTMLElement>('[data-view]'))) {
    button.classList.toggle('active', button.dataset.view === view);
  }
  for (const panel of Array.from(document.querySelectorAll<HTMLElement>('.view'))) {
    panel.classList.toggle('active', panel.dataset.panel === view);
  }
}

async function boot(options: { silent?: boolean } = {}): Promise<void> {
  try {
    if (options.silent) {
      setStatus('connecting');
    }
    await client.connect();
    const appInfo = await client.getAppInfo();
    elements.projectRoot.textContent = `${appInfo.projectRoot} · v${appInfo.version}`;
    setStatus('ready', 'ready');
    await refreshConfig();
    await refreshSkills();
    await refreshSessions();
    await refreshGoals();
    if (appInfo.needsSetup) {
      setStatus('needs setup', 'error');
      activateView('setup');
    } else if (document.querySelector<HTMLElement>('.view.active')?.dataset.panel === 'setup') {
      activateView('chat');
    }
  } catch (error) {
    if (options.silent) {
      setStatus('error', 'error');
    } else {
      displayError(error);
    }
  }
}

document.querySelectorAll<HTMLElement>('.sidebar-action[data-view]').forEach((button) => {
  button.addEventListener('click', () => {
    const view = button.dataset.view || 'chat';
    if (view === 'setup') {
      prepareNewProjectForm();
      return;
    }
    startNewChat();
  });
});

document.querySelectorAll<HTMLElement>('.settings-tab').forEach((button) => {
  button.addEventListener('click', () => activateSettingsPanel(button.dataset.settingsView || 'team'));
});

document.querySelectorAll<HTMLElement>('[data-inspector-card]').forEach((card) => {
  const toggle = card.querySelector<HTMLButtonElement>('.inspector-card-toggle');
  toggle?.addEventListener('click', () => {
    card.classList.toggle('collapsed');
  });
});

document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest('.session-menu-wrap')) {
    return;
  }
  closeSessionMenus();
});

elements.settingsButton.addEventListener('click', () => openSettings('team'));
elements.closeSettings.addEventListener('click', closeSettings);
elements.settingsOverlay.addEventListener('click', closeSettings);
elements.runInspectorButton.addEventListener('click', () => {
  toggleRunInspector().catch(displayError);
});
elements.closeRunInspector.addEventListener('click', closeRunInspector);
elements.goalModeButton.addEventListener('click', openGoalDrawer);
elements.closeGoalDrawer.addEventListener('click', closeGoalDrawer);

elements.goalForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const objective = textarea('goalObjective').value.trim();
  if (!objective) return;
  try {
    const goal = await client.createGoal({ objective, leaderAgent: select('goalLeader').value || undefined });
    selectedGoalId = goal.id;
    textarea('goalObjective').value = '';
    await refreshGoals();
  } catch (error) {
    displayError(error);
  }
});

async function applySelectedGoalAction(action: (goalId: string) => Promise<OrchestrationGoalRecord>): Promise<void> {
  if (!selectedGoalId) return;
  await action(selectedGoalId);
  await refreshGoals();
}

elements.startGoal.addEventListener('click', () => applySelectedGoalAction((goalId) => client.startGoal(goalId)).catch(displayError));
elements.pauseGoal.addEventListener('click', () => applySelectedGoalAction((goalId) => client.pauseGoal(goalId)).catch(displayError));
elements.resumeGoal.addEventListener('click', () => applySelectedGoalAction((goalId) => client.resumeGoal(goalId)).catch(displayError));
elements.advanceGoal.addEventListener('click', () => applySelectedGoalAction((goalId) => client.advanceGoal(goalId)).catch(displayError));
elements.cancelGoal.addEventListener('click', () => applySelectedGoalAction((goalId) => client.cancelGoal(goalId)).catch(displayError));

elements.projectNewChat.addEventListener('click', startNewChat);
elements.focusTaskComposer.addEventListener('click', () => {
  activateView('chat');
  textarea('prompt').focus();
});

elements.composer.addEventListener('submit', async (event) => {
  event.preventDefault();
  const prompt = textarea('prompt').value.trim();
  if (!prompt) {
    return;
  }
  appendMessage('user', prompt);
  textarea('prompt').value = '';
  try {
    const handle = await client.sendMessage({
      prompt,
      sessionId: input('sessionId').value.trim() || undefined,
      agent: select('agent').value || undefined,
    });
    client.state.activeRunId = handle.runId;
    input('sessionId').value = handle.sessionId;
    setStatus(handle.status, 'ready');
  } catch (error) {
    displayError(error);
  }
});

elements.setupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const activeProject = input('setupProjectId').value.trim() || 'default';
  const projectDir = input('setupRootDir').value.trim();
  if (!projectDir) {
    appendEventLine('启动前必须设置工作项目目录。');
    return;
  }
  try {
    const config = await client.updateConfig({
      activeProject,
      workProjects: {
        ...(currentConfig?.workProjects ?? {}),
        [activeProject]: {
          rootDir: projectDir,
          workDir: projectDir,
          addDirs: [projectDir],
        },
      },
      workspace: {
        cwd: projectDir,
        sharedDir: projectDir,
        addDirs: [projectDir],
      },
    });
    currentConfig = config;
    elements.configView.textContent = JSON.stringify(config, null, 2);
    renderAgents(config);
    syncSetupForm(config);
    renderProjectSpaces(config);
    updateActiveProjectHeader(config);
    updateNavigationAvailability();
    setStatus('saved', 'ready');
    activateView('chat');
  } catch (error) {
    displayError(error);
  }
});

elements.browseSetupRoot.addEventListener('click', async () => {
  const selected = await client.selectDirectory();
  if (selected) {
    input('setupRootDir').value = selected;
  }
});

elements.cancelRun.addEventListener('click', async () => {
  const runId = client.state.activeRunId;
  if (!runId) {
    return;
  }
  try {
    await client.cancelRun(runId);
  } catch (error) {
    displayError(error);
  }
});

elements.refreshSessions.addEventListener('click', () => {
  refreshSessions().catch(displayError);
});

elements.searchButton.addEventListener('click', async () => {
  try {
    const query = input('search').value.trim();
    renderSessions(
      query ? await client.searchSessions(query) : await client.listSessions(50),
      { updateState: !query }
    );
  } catch (error) {
    displayError(error);
  }
});

elements.newAgentButton.addEventListener('click', () => {
  startNewAgentEdit();
});

elements.agentForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const agentName = isCreatingAgent ? input('agentName').value.trim() : editingAgentId;
  const description = input('agentDescription').value.trim();
  const promptPath = input('agentPromptPath').value.trim();
  const promptContent = textarea('agentPromptContent').value;
  if (!agentName || !description || !promptContent.trim()) {
    appendEventLine('请填写智能体名称、描述与系统提示词内容！');
    return;
  }
  if (isCreatingAgent && currentConfig?.agents[agentName]) {
    appendEventLine(`智能体 ${agentName} 已存在，请更换名称或选择已有智能体编辑。`);
    return;
  }
  try {
    const importedSkillIds: string[] = [];
    for (const sourcePath of parseList(textarea('agentImportSkills').value)) {
      const document = await client.importSkill({ sourcePath });
      importedSkillIds.push(document.id);
    }
    const skills = [...new Set([...parseList(textarea('agentSkills').value), ...importedSkillIds])];
    const resolvedPath = resolveAgentPromptPath(agentName, promptPath);
    const config = await client.updateAgent({
      agentName,
      description,
      prompt: resolvedPath,
      skills,
      args: readAgentArgsForm(),
      makeMaster: input('agentMaster').checked,
    });
    if (promptContent.trim()) {
      await client.updatePrompt({ promptId: agentName, content: promptContent, promptPath: resolvedPath });
    }
    textarea('agentImportSkills').value = '';
    elements.configView.textContent = JSON.stringify(config, null, 2);
    renderAgents(config);
    await selectAgentForEdit(agentName);
    setStatus('saved', 'ready');
  } catch (error) {
    displayError(error);
  }
});

textarea('agentSkills').addEventListener('input', () => {
  renderAgentSkillDetails(parseList(textarea('agentSkills').value)).catch(displayError);
});

elements.teamSystemPromptPathInput.addEventListener('input', () => {
  setElementText('teamSystemPromptPath', input('teamSystemPromptPathInput').value.trim() || '-');
});

elements.browseAgentPromptPath.addEventListener('click', async () => {
  const selected = await client.selectFile({
    filters: [
      { name: 'Markdown', extensions: ['md'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  if (selected) {
    input('agentPromptPath').value = selected;
  }
});

elements.browseTeamSystemPromptPath.addEventListener('click', async () => {
  const selected = await client.selectFile({
    filters: [
      { name: 'Markdown', extensions: ['md'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  if (selected) {
    input('teamSystemPromptPathInput').value = selected;
    setElementText('teamSystemPromptPath', selected);
  }
});

elements.refreshTeamConfig.addEventListener('click', () => {
  refreshConfig().catch(displayError);
});

input('teamMasterAgent').addEventListener('change', () => {
  const agentName = input('teamMasterAgent').value.trim();
  if (!agentName || !currentConfig) {
    return;
  }
  input('teamSystemPromptPathInput').value = currentConfig.agents[agentName]?.prompt ?? resolveAgentPromptPath(agentName, '');
  setElementText('teamSystemPromptPath', input('teamSystemPromptPathInput').value || '-');
  loadTeamPromptContent(agentName).catch(displayError);
});

elements.teamConfigForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!currentConfig) {
    return;
  }
  try {
    const masterAgent = input('teamMasterAgent').value.trim() || currentConfig.masterAgent;
    const promptContent = textarea('teamSystemPromptContent').value;
    const resolvedPath = resolveAgentPromptPath(masterAgent, input('teamSystemPromptPathInput').value);
    if (!currentConfig.agents[masterAgent]) {
      appendEventLine(`主调度智能体 ${masterAgent} 不存在，请先在协同智能体中创建。`);
      return;
    }
    if (masterAgent !== currentConfig.masterAgent) {
      await client.setMasterAgent(masterAgent);
    }
    if (promptContent.trim()) {
      await client.updatePrompt({
        promptId: masterAgent,
        content: promptContent,
        promptPath: resolvedPath,
      });
    } else if (resolvedPath !== currentConfig.agents[masterAgent]?.prompt) {
      await client.updateAgent({
        agentName: masterAgent,
        description: currentConfig.agents[masterAgent].description,
        prompt: resolvedPath,
        skills: currentConfig.agents[masterAgent].skills,
      });
    }
    await refreshConfig();
    setStatus('saved', 'ready');
  } catch (error) {
    displayError(error);
  }
});

elements.setMasterAgent.addEventListener('click', async () => {
  const agentName = editingAgentId || input('agentName').value.trim();
  if (!agentName) {
    return;
  }
  try {
    const config = await client.setMasterAgent(agentName);
    elements.configView.textContent = JSON.stringify(config, null, 2);
    await refreshConfig();
    selectAgentForEdit(agentName).catch(displayError);
    setStatus('saved', 'ready');
  } catch (error) {
    displayError(error);
  }
});

elements.removeAgent.addEventListener('click', async () => {
  const agentName = editingAgentId || input('agentName').value.trim();
  if (!agentName) {
    return;
  }
  if (agentName === currentConfig?.masterAgent) {
    appendEventLine('无法删除主调度智能体，请先切换主调度。');
    return;
  }
  if (!window.confirm(`确定要删除智能体 ${agentName} 吗？`)) {
    return;
  }
  try {
    const config = await client.removeAgent(agentName);
    startNewAgentEdit();
    elements.configView.textContent = JSON.stringify(config, null, 2);
    await refreshConfig();
    setStatus('saved', 'ready');
  } catch (error) {
    displayError(error);
  }
});

elements.configForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const activeProject = input('configActiveProject').value.trim();
  const projectDir = input('configWorkProjectRoot').value.trim();
  if (!activeProject || !projectDir) {
    appendEventLine('启动前必须设置工作项目 ID 和工作项目目录。');
    return;
  }
  try {
    const permissionMode = select('configPermissionMode').value as NonNullable<
      ResolvedGatewayConfig['claude']['defaultArgs']['permissionMode']
    >;
    const config = await client.updateConfig({
      server: {
        dataDir: input('configDataDir').value.trim() || undefined,
      },
      claude: {
        executable: input('configClaudeExecutable').value.trim() || 'claude',
        defaultArgs: {
          model: input('configModel').value.trim() || undefined,
          permissionMode,
        },
      },
      orchestration: {
        enforceReview: input('configEnforceReview').checked,
        reviewerAgent: input('configReviewerAgent').value.trim() || 'case-review-agent',
        passPattern: input('configPassPattern').value.trim() || '\\bPASS\\b',
        requireFinalReview: input('configRequireFinalReview').checked,
        autoResume: input('configAutoResume').checked,
        maxParallelAgents: Number(input('configMaxParallelAgents').value) || 3,
        maxAttemptsPerStep: Number(input('configMaxAttemptsPerStep').value) || 3,
        maxPlanRevisions: Number(input('configMaxPlanRevisions').value) || 20,
      },
      activeProject,
      workProjects: {
        ...(currentConfig?.workProjects ?? {}),
        [activeProject]: {
          rootDir: projectDir,
          workDir: projectDir,
          addDirs: parseList(textarea('configAddDirs').value),
        },
      },
      workspace: {
        cwd: projectDir,
        sharedDir: projectDir,
        addDirs: parseList(textarea('configAddDirs').value),
      },
    });
    elements.configView.textContent = JSON.stringify(config, null, 2);
    renderAgents(config);
    syncSetupForm(config);
    renderProjectSpaces(config);
    updateActiveProjectHeader(config);
    updateNavigationAvailability();
    setStatus('saved', 'ready');
  } catch (error) {
    displayError(error);
  }
});

elements.refreshSkills.addEventListener('click', () => {
  refreshSkills().catch(displayError);
});

input('skillId').addEventListener('change', async () => {
  const skillId = input('skillId').value.trim();
  if (!skillId) {
    return;
  }
  try {
    const skill = await client.getSkill(skillId);
    textarea('skillContent').value = skill.content ?? '';
  } catch (error) {
    displayError(error);
  }
});

elements.skillForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await client.updateSkill({
      skillId: input('skillId').value.trim(),
      content: textarea('skillContent').value,
      scope: 'project',
    });
    setStatus('saved', 'ready');
    await refreshSkills();
  } catch (error) {
    displayError(error);
  }
});

elements.skillImportForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const sourcePath = input('importSkillPath').value.trim();
    if (!sourcePath) {
      appendEventLine('请填写要导入的技能文件或目录路径。');
      return;
    }
    const document = await client.importSkill({
      sourcePath,
      skillId: input('importSkillId').value.trim() || undefined,
    });
    input('skillId').value = document.id;
    textarea('skillContent').value = document.content ?? '';
    input('importSkillPath').value = '';
    input('importSkillId').value = '';
    await refreshSkills();
    setStatus('saved', 'ready');
  } catch (error) {
    displayError(error);
  }
});

elements.browseImportSkillPath.addEventListener('click', async () => {
  const selected = await client.selectFile({
    filters: [
      { name: 'Markdown or Skill', extensions: ['md'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  if (selected) {
    input('importSkillPath').value = selected;
  }
});

input('promptId').addEventListener('change', async () => {
  const promptId = input('promptId').value.trim();
  if (!promptId) {
    return;
  }
  try {
    const prompt = await client.getPrompt(promptId);
    textarea('promptContent').value = prompt.content ?? '';
  } catch (error) {
    displayError(error);
  }
});

elements.promptForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await client.updatePrompt({
      promptId: input('promptId').value.trim(),
      content: textarea('promptContent').value,
    });
    setStatus('saved', 'ready');
  } catch (error) {
    displayError(error);
  }
});

boot().catch(displayError);
