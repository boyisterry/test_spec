import { BrowserRpcRuntimeClient } from '../core/browser-rpc-client.js';
import { resolveAgentPromptPath } from '../core/agent-prompt.js';
import { getAgentTemplateViews, getAgentViews } from '../core/config-model.js';
import { normalizeRuntimeStreamEvents } from '../core/stream-format.js';
import type { ResolvedGatewayConfig } from '../../gateway/config/index.js';
import type { RuntimeEvent } from '../../gateway/service/index.js';
import type { GatewayAgentEventRecord, GatewayRunRecord, GatewaySessionRecord } from '../../gateway/store/types.js';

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
  'transcript',
  'composer',
  'prompt',
  'sessionId',
  'agent',
  'agentForm',
  'agentName',
  'agentDescription',
  'agentPromptPath',
  'agentPromptContent',
  'agentCwd',
  'agentSkills',
  'agentImportSkills',
  'agentMaster',
  'setMasterAgent',
  'removeAgent',
  'agentsConfig',
  'teamConfigForm',
  'teamMasterAgentName',
  'teamSystemPromptPath',
  'teamSystemPromptPathInput',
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
  'configWorkProjectDir',
  'configSharedDir',
  'configWorkspaceCwd',
  'configRunDir',
  'configAddDirs',
  'configHost',
  'configPort',
  'configDataDir',
  'configClaudeExecutable',
  'configModel',
  'configPermissionMode',
  'configView',
  'refreshSkills',
  'skillList',
  'skillForm',
  'skillId',
  'skillContent',
  'skillImportForm',
  'importSkillPath',
  'importSkillId',
  'promptForm',
  'promptId',
  'promptContent',
]);

let currentConfig: ResolvedGatewayConfig | null = null;
let selectedRawEventsRunId = '';
const streamBubbles = new Map<string, HTMLElement>();

const params = new URLSearchParams(window.location.search);
const bootstrapToken = params.get('bootstrap');
const queryToken = params.get('token');
window.history.replaceState({}, document.title, window.location.pathname);

const client = new BrowserRpcRuntimeClient({
  bootstrapToken,
  token: queryToken,
  storage: window.sessionStorage,
});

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
    'error': '服务异常',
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

function appendMessage(role: 'user' | 'assistant' | 'event', content: string): HTMLElement {
  const node = document.createElement('div');
  node.className = `message ${role}`;
  node.textContent = content;
  elements.transcript.appendChild(node);
  elements.transcript.scrollTop = elements.transcript.scrollHeight;
  return node;
}

function appendEventLine(content: string): void {
  appendMessage('event', content);
}

function displayError(error: unknown): void {
  setStatus('error', 'error');
  appendEventLine(error instanceof Error ? error.message : String(error));
}

function setElementText(id: string, text: string): void {
  elements[id].textContent = text;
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

function getCurrentPromptDocumentPath(config: ResolvedGatewayConfig): string {
  const agent = config.agents[config.masterAgent];
  return agent ? agent.prompt : '';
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
  renderAgentConfig(config);
  renderTeamConfig(config);
}

async function selectAgentForEdit(name: string): Promise<void> {
  if (!currentConfig?.agents[name]) {
    return;
  }
  const agent = currentConfig.agents[name];
  const resolvedCwd = currentConfig.agentWorkspaces[name] ?? '';
  input('agentName').value = name;
  input('agentDescription').value = agent.description;
  input('agentPromptPath').value = agent.prompt;
  input('agentCwd').value = resolvedCwd;
  textarea('agentSkills').value = agent.skills.join('\n');
  textarea('agentImportSkills').value = '';
  input('agentMaster').checked = name === currentConfig.masterAgent;
  try {
    const promptDoc = await client.call<{ content?: string }>('getPrompt', { promptId: name });
    textarea('agentPromptContent').value = promptDoc.content ?? '';
  } catch (error) {
    textarea('agentPromptContent').value = '';
    displayError(error);
  }
}

async function loadTeamPromptContent(agentName: string): Promise<void> {
  if (!currentConfig?.agents[agentName]) {
    textarea('teamSystemPromptContent').value = '';
    return;
  }
  try {
    const promptDoc = await client.call<{ content?: string }>('getPrompt', { promptId: agentName });
    textarea('teamSystemPromptContent').value = promptDoc.content ?? '';
  } catch (error) {
    textarea('teamSystemPromptContent').value = '';
    displayError(error);
  }
}

function renderAgentConfig(config: ResolvedGatewayConfig): void {
  elements.agentsConfig.textContent = '';
  const agents = getAgentViews(config);
  for (const agent of agents) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'agent-row';
    button.textContent = `${agent.master ? '[主] ' : ''}${agent.name} — ${agent.description}`;
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = `工作目录: ${agent.resolvedCwd ?? '(自动)'}` + ` | 技能: ${agent.skills.length > 0 ? agent.skills.join(', ') : '共享技能'}`;
    button.appendChild(meta);
    button.addEventListener('click', () => {
      selectAgentForEdit(agent.name).catch(displayError);
    });
    elements.agentsConfig.appendChild(button);
  }
  if (agents.length > 0 && !input('agentName').value) {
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
    const title = document.createElement('span');
    title.className = 'responsibility-title';
    title.textContent = responsibility.agentName;
    row.appendChild(title);
    const description = document.createElement('span');
    description.className = 'responsibility-meta';
    description.textContent = responsibility.description;
    row.appendChild(description);
    const prompt = document.createElement('span');
    prompt.className = 'responsibility-meta';
    prompt.textContent = `提示词: ${responsibility.promptPath}`;
    row.appendChild(prompt);
    if (responsibility.skills.length > 0) {
      const skills = document.createElement('span');
      skills.className = 'responsibility-meta';
      skills.textContent = `技能: ${responsibility.skills.join(', ')}`;
      row.appendChild(skills);
    }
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
    const title = document.createElement('span');
    title.className = 'responsibility-title';
    title.textContent = agentName;
    row.appendChild(title);
    const description = document.createElement('span');
    description.className = 'responsibility-meta';
    description.textContent = agent.description;
    row.appendChild(description);
    const actions = document.createElement('div');
    actions.className = 'team-inserted-actions';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'secondary';
    remove.textContent = '移除';
    remove.addEventListener('click', async () => {
      try {
        await client.call<ResolvedGatewayConfig>('removeAgent', { agentName });
        await refreshConfig();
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
  renderTeamAvailableAgents(config);
}

function renderTeamAvailableAgents(config: ResolvedGatewayConfig): void {
  elements.teamAvailableAgents.textContent = '';
  const templates = getAgentTemplateViews(config);
  for (const template of templates) {
    const row = document.createElement('div');
    row.className = 'template-row';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'agent-row';
    button.textContent = `${template.configured ? '[已插入] ' : ''}${template.name} — ${template.description}`;
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'secondary';
    add.textContent = template.configured ? '已插入' : '插入团队';
    add.disabled = template.configured;
    add.addEventListener('click', async () => {
      try {
        await client.call<ResolvedGatewayConfig>('addAgentFromTemplate', { templateName: template.name });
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
  if (templates.length === 0) {
    elements.teamAvailableAgents.className = 'agent-list empty-state';
    elements.teamAvailableAgents.textContent = '暂无可用子 agent 模板。';
  } else {
    elements.teamAvailableAgents.className = 'agent-list';
  }
}

function renderSessions(sessions: GatewaySessionRecord[], options: { updateState?: boolean } = {}): void {
  elements.sessions.textContent = '';
  if (options.updateState !== false) {
    client.state.setSessions(sessions);
  }
  for (const session of sessions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'session';
    const id = document.createElement('span');
    id.className = 'session-id';
    id.textContent = session.id;
    const meta = document.createElement('span');
    meta.className = 'session-meta';
    meta.textContent = `${translateStatus(session.status)} — ${session.agent}`;
    button.appendChild(id);
    button.appendChild(meta);
    button.addEventListener('click', () => loadSession(session.id).catch(displayError));
    elements.sessions.appendChild(button);
  }
}

async function loadRawEvents(runId: string): Promise<void> {
  selectedRawEventsRunId = runId;
  const events = await client.listRawEvents({ runId });
  elements.rawEvents.textContent = JSON.stringify(events, null, 2);
}

function renderRuns(runs: GatewayRunRecord[]): void {
  client.state.setRuns(runs);
  elements.runs.textContent = '';
  if (runs.length === 0) {
    selectedRawEventsRunId = '';
    elements.rawEvents.textContent = '';
    return;
  }
  for (const run of runs) {
    const started = run.startedAt ? new Date(run.startedAt).toLocaleString('zh-CN') : '未启动';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'run-row';
    button.textContent = `${run.id}  [${translateStatus(run.status)}]  ${run.agent}`;
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = `工作目录: ${run.cwd} | 启动: ${started}${run.error ? ` | 错误: ${run.error}` : ''}`;
    button.appendChild(meta);
    button.addEventListener('click', () => loadRawEvents(run.id).catch(displayError));
    elements.runs.appendChild(button);
  }
  const selectedStillVisible = runs.some((run) => run.id === selectedRawEventsRunId);
  if (!selectedStillVisible) {
    loadRawEvents(runs[runs.length - 1].id).catch(displayError);
  }
}

function renderAgentEvents(events: GatewayAgentEventRecord[]): void {
  elements.agentEvents.textContent = events.map((event) => {
    const head = `[${event.agentName}] ${translateEventKind(event.eventKind)}`;
    return event.content ? `${head}: ${event.content}` : head;
  }).join('\n');
}

async function refreshSessions(): Promise<void> {
  renderSessions(await client.listSessions(50));
}

async function refreshConfig(): Promise<void> {
  const config = await client.getEffectiveConfig();
  elements.projectRoot.textContent = config.projectRoot;
  elements.configView.textContent = JSON.stringify(config, null, 2);
  input('configActiveProject').value = config.activeProject ?? 'default';
  input('configWorkProjectRoot').value = config.activeWorkProject?.rootDir ?? config.workspace.cwd;
  input('configWorkProjectDir').value = config.activeWorkProject?.workDir ?? config.workspace.sharedDir;
  input('configSharedDir').value = config.workspace.sharedDir;
  input('configWorkspaceCwd').value = config.workspace.cwd;
  input('configRunDir').value = config.workspace.runDir;
  textarea('configAddDirs').value = config.workspace.addDirs.join('\n');
  input('configHost').value = config.server.host;
  input('configPort').value = String(config.server.port);
  input('configDataDir').value = config.server.dataDir;
  input('configClaudeExecutable').value = config.claude.executable;
  input('configModel').value = config.claude.defaultArgs.model ?? '';
  select('configPermissionMode').value = config.claude.defaultArgs.permissionMode;
  input('teamMasterAgent').value = config.masterAgent;
  setElementText('teamMasterAgentName', config.masterAgent);
  input('teamSystemPromptPathInput').value = getCurrentPromptDocumentPath(config);
  setElementText('teamSystemPromptPath', getCurrentPromptDocumentPath(config) || '-');
  try {
    const promptDoc = await client.call<{ content?: string }>('getPrompt', { promptId: config.masterAgent });
    textarea('teamSystemPromptContent').value = promptDoc.content ?? '';
  } catch (error) {
    textarea('teamSystemPromptContent').value = '';
    displayError(error);
  }
  renderAgents(config);
}

async function refreshSkills(): Promise<void> {
  const skills = await client.call<SkillSummary[]>('listSkills');
  elements.skillList.textContent = '';
  for (const skill of skills) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'skill-row';
    button.textContent = `${skill.id} (${skill.source})`;
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = skill.path;
    button.appendChild(meta);
    button.addEventListener('click', async () => {
      input('skillId').value = skill.id;
      const document = await client.call<{ content?: string }>('getSkill', { skillId: skill.id });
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
  client.state.setMessages(sessionId, messages);
  elements.transcript.textContent = '';
  streamBubbles.clear();
  for (const message of messages) {
    appendMessage(message.role === 'user' ? 'user' : 'assistant', message.content);
  }
  renderAgentEvents(events);
  renderRuns(runs);
  activateView('chat');
}

function handleRuntimeEvent(event: RuntimeEvent): void {
  if (event.type === 'run.queued') {
    input('sessionId').value = event.sessionId || input('sessionId').value;
    setStatus('running', 'ready');
    return;
  }

  if (
    event.type === 'run.completed' ||
    event.type === 'run.failed' ||
    event.type === 'run.cancelled' ||
    event.type === 'run.conflict'
  ) {
    if (event.runId) {
      streamBubbles.delete(event.runId);
    }
    setStatus(event.status || 'finished', event.type === 'run.failed' || event.type === 'run.conflict' ? 'error' : 'ready');
    refreshSessions().catch(displayError);
    if (event.sessionId) {
      Promise.all([
        client.listSessionAgentEvents(event.sessionId),
        client.listRuns(event.sessionId),
      ]).then(([events, runs]) => {
        renderAgentEvents(events);
        renderRuns(runs);
      }).catch(displayError);
    }
    return;
  }

  if (event.type === 'run.cancel.requested') {
    setStatus('cancelling', 'ready');
    return;
  }

  const streams = normalizeRuntimeStreamEvents(event);
  if (streams.length === 0) {
    return;
  }

  for (const stream of streams) {
    if (stream.kind === 'assistant_delta' && stream.text) {
      const runId = event.runId || 'current';
      let bubble = streamBubbles.get(runId);
      if (!bubble) {
        bubble = appendMessage('assistant', '');
        streamBubbles.set(runId, bubble);
      }
      bubble.textContent += stream.text;
      elements.transcript.scrollTop = elements.transcript.scrollHeight;
    } else if (stream.kind === 'assistant_message' && stream.text) {
      const runId = event.runId || 'current';
      const bubble = streamBubbles.get(runId);
      if (bubble) {
        bubble.textContent = stream.text;
        streamBubbles.delete(runId);
      } else {
        appendMessage('assistant', stream.text);
      }
    } else if (stream.kind === 'tool_call') {
      appendEventLine(`[工具调用] ${stream.title ?? '未知工具'}`);
    }
  }
}

function activateView(view: string): void {
  for (const button of Array.from(document.querySelectorAll<HTMLElement>('.nav-button'))) {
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
    setStatus('ready', 'ready');
    await refreshConfig();
    await refreshSkills();
    await refreshSessions();
  } catch (error) {
    if (options.silent) {
      setStatus('error', 'error');
    } else {
      displayError(error);
    }
  }
}

document.querySelectorAll<HTMLElement>('.nav-button').forEach((button) => {
  button.addEventListener('click', () => activateView(button.dataset.view || 'chat'));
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

elements.agentForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const agentName = input('agentName').value.trim();
  const description = input('agentDescription').value.trim();
  const promptPath = input('agentPromptPath').value.trim();
  const promptContent = textarea('agentPromptContent').value;
  if (!agentName || !description || !promptContent.trim()) {
    appendEventLine('请填写智能体名称、描述与系统提示词内容！');
    return;
  }
  try {
    const importedSkillIds: string[] = [];
    for (const sourcePath of parseList(textarea('agentImportSkills').value)) {
      const document = await client.call<{ id: string }>('importSkill', { sourcePath });
      importedSkillIds.push(document.id);
    }
    const skills = [...new Set([...parseList(textarea('agentSkills').value), ...importedSkillIds])];
    const resolvedPath = resolveAgentPromptPath(agentName, promptPath);
    const config = await client.call<ResolvedGatewayConfig>('updateAgent', {
      agentName,
      description,
      prompt: resolvedPath,
      skills,
      makeMaster: input('agentMaster').checked,
    });
    if (promptContent.trim()) {
      await client.call('updatePrompt', {
        promptId: agentName,
        content: promptContent,
        promptPath: resolvedPath,
      });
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

elements.setMasterAgent.addEventListener('click', async () => {
  const agentName = input('agentName').value.trim();
  if (!agentName) {
    return;
  }
  try {
    const config = await client.call<ResolvedGatewayConfig>('setMasterAgent', { agentName });
    elements.configView.textContent = JSON.stringify(config, null, 2);
    await refreshConfig();
    selectAgentForEdit(agentName).catch(displayError);
    setStatus('saved', 'ready');
  } catch (error) {
    displayError(error);
  }
});

elements.removeAgent.addEventListener('click', async () => {
  const agentName = input('agentName').value.trim();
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
    const config = await client.call<ResolvedGatewayConfig>('removeAgent', { agentName });
    input('agentName').value = '';
    input('agentDescription').value = '';
    input('agentPromptPath').value = '';
    textarea('agentPromptContent').value = '';
    input('agentCwd').value = '';
    textarea('agentSkills').value = '';
    textarea('agentImportSkills').value = '';
    input('agentMaster').checked = false;
    elements.configView.textContent = JSON.stringify(config, null, 2);
    await refreshConfig();
    setStatus('saved', 'ready');
  } catch (error) {
    displayError(error);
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
      await client.call('setMasterAgent', { agentName: masterAgent });
    }
    if (promptContent.trim()) {
      await client.call('updatePrompt', {
        promptId: masterAgent,
        content: promptContent,
        promptPath: resolvedPath,
      });
    } else if (resolvedPath !== currentConfig.agents[masterAgent]?.prompt) {
      await client.call('updateAgent', {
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

elements.configForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const activeProject = input('configActiveProject').value.trim();
  const workDir = input('configWorkProjectDir').value.trim() || input('configSharedDir').value.trim();
  if (!activeProject || !workDir) {
    appendEventLine('启动前必须设置工作项目 ID 和工作项目目录。');
    return;
  }
  const port = Number(input('configPort').value.trim());
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    appendEventLine('服务端口必须是 1-65535 的整数。');
    return;
  }
  try {
    const config = await client.call<ResolvedGatewayConfig>('updateConfig', {
      patch: {
        server: {
          host: input('configHost').value.trim() || '127.0.0.1',
          port,
          dataDir: input('configDataDir').value.trim() || undefined,
        },
        claude: {
          executable: input('configClaudeExecutable').value.trim() || 'claude',
          defaultArgs: {
            model: input('configModel').value.trim() || undefined,
            permissionMode: select('configPermissionMode').value || 'acceptEdits',
          },
        },
        activeProject,
        workProjects: {
          ...(currentConfig?.workProjects ?? {}),
          [activeProject]: {
            rootDir: input('configWorkProjectRoot').value.trim() || '.',
            workDir,
            addDirs: parseList(textarea('configAddDirs').value),
          },
        },
        workspace: {
          cwd: input('configWorkspaceCwd').value.trim() || '.',
          sharedDir: input('configSharedDir').value.trim() || workDir,
          runDir: input('configRunDir').value.trim() || '.testspec/runs',
          addDirs: parseList(textarea('configAddDirs').value),
        },
      },
    });
    elements.configView.textContent = JSON.stringify(config, null, 2);
    renderAgents(config);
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
    const skill = await client.call<{ content?: string }>('getSkill', { skillId });
    textarea('skillContent').value = skill.content ?? '';
  } catch (error) {
    displayError(error);
  }
});

elements.skillForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await client.call('updateSkill', {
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
    const document = await client.call<{ id: string; content?: string }>('importSkill', {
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

input('promptId').addEventListener('change', async () => {
  const promptId = input('promptId').value.trim();
  if (!promptId) {
    return;
  }
  try {
    const prompt = await client.call<{ content?: string }>('getPrompt', { promptId });
    textarea('promptContent').value = prompt.content ?? '';
  } catch (error) {
    displayError(error);
  }
});

elements.promptForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await client.call('updatePrompt', {
      promptId: input('promptId').value.trim(),
      content: textarea('promptContent').value,
    });
    setStatus('saved', 'ready');
  } catch (error) {
    displayError(error);
  }
});

boot().catch(displayError);

window.setInterval(() => {
  if (!client.connected) {
    boot({ silent: true }).catch(() => undefined);
  }
}, 5000);
