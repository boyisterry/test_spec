import { createRequire } from 'node:module';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ClientRuntimeHost } from './runtime-host.js';

const require = createRequire(import.meta.url);
const electron = require('electron') as {
  app: {
    getPath(name: string): string;
    on(event: string, listener: (...args: unknown[]) => void): void;
    whenReady(): Promise<void>;
    quit(): void;
  };
  BrowserWindow: new (options: Record<string, unknown>) => {
    loadFile(filePath: string): Promise<void>;
    on(event: string, listener: (...args: unknown[]) => void): void;
    webContents: {
      capturePage(): Promise<{ toPNG(): Buffer }>;
      executeJavaScript<T = unknown>(code: string): Promise<T>;
      send(channel: string, ...args: unknown[]): void;
      setWindowOpenHandler(handler: (details: { url: string }) => { action: 'allow' | 'deny' }): void;
    };
  };
  ipcMain: {
    handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void;
    removeHandler(channel: string): void;
  };
  dialog: {
    showOpenDialog(options: Record<string, unknown>): Promise<{ canceled: boolean; filePaths: string[] }>;
    showErrorBox(title: string, content: string): void;
  };
  shell: {
    openExternal(url: string): Promise<void>;
  };
};

const appDir = path.dirname(fileURLToPath(import.meta.url));

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index >= 0 && process.argv[index + 1]) {
    return process.argv[index + 1];
  }
  const prefix = `${name}=`;
  const inline = process.argv.find((arg) => arg.startsWith(prefix));
  return inline?.slice(prefix.length);
}

function hasFlag(name: string): boolean {
  return process.argv.includes(name);
}

function registerIpc(host: ClientRuntimeHost): void {
  const record = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};

  electron.ipcMain.handle('testspec:getAppInfo', () => host.getAppInfo());
  electron.ipcMain.handle('testspec:sendMessage', (_event, params) => host.sendMessage(record(params)));
  electron.ipcMain.handle('testspec:cancelRun', (_event, runId) => host.cancelRun(String(runId ?? '')));
  electron.ipcMain.handle('testspec:getEffectiveConfig', () => host.getEffectiveConfig());
  electron.ipcMain.handle('testspec:updateConfig', (_event, patch) => host.updateConfig(patch));
  electron.ipcMain.handle('testspec:updateAgent', (_event, params) => host.updateAgent(record(params)));
  electron.ipcMain.handle('testspec:setMasterAgent', (_event, agentName) => host.setMasterAgent(String(agentName ?? '')));
  electron.ipcMain.handle('testspec:removeAgent', (_event, agentName) => host.removeAgent(String(agentName ?? '')));
  electron.ipcMain.handle('testspec:listAgentTemplates', () => host.listAgentTemplates());
  electron.ipcMain.handle('testspec:addAgentFromTemplate', (_event, params) => host.addAgentFromTemplate(record(params)));
  electron.ipcMain.handle('testspec:getSkill', (_event, skillId) => host.getSkill(String(skillId ?? '')));
  electron.ipcMain.handle('testspec:listSkills', () => host.listSkills());
  electron.ipcMain.handle('testspec:importSkill', (_event, params) => host.importSkill(record(params)));
  electron.ipcMain.handle('testspec:updateSkill', (_event, params) => host.updateSkill(record(params)));
  electron.ipcMain.handle('testspec:getPrompt', (_event, promptId) => host.getPrompt(String(promptId ?? '')));
  electron.ipcMain.handle('testspec:updatePrompt', (_event, params) => host.updatePrompt(record(params)));
  electron.ipcMain.handle('testspec:listSessions', (_event, limit) => host.listSessions(typeof limit === 'number' ? limit : undefined));
  electron.ipcMain.handle('testspec:getSession', (_event, sessionId) => host.getSession(String(sessionId ?? '')));
  electron.ipcMain.handle('testspec:updateSessionTitle', (_event, params) => host.updateSessionTitle(record(params)));
  electron.ipcMain.handle('testspec:deleteSession', (_event, sessionId) => host.deleteSession(String(sessionId ?? '')));
  electron.ipcMain.handle('testspec:getSessionMessages', (_event, sessionId) => host.getSessionMessages(String(sessionId ?? '')));
  electron.ipcMain.handle('testspec:searchSessions', (_event, query) => host.searchSessions(String(query ?? '')));
  electron.ipcMain.handle('testspec:listRuns', (_event, sessionId) => host.listRuns(String(sessionId ?? '')));
  electron.ipcMain.handle('testspec:getRun', (_event, runId) => host.getRun(String(runId ?? '')));
  electron.ipcMain.handle('testspec:listRunEvents', (_event, runId) => host.listRunEvents(String(runId ?? '')));
  electron.ipcMain.handle('testspec:listSessionAgentEvents', (_event, sessionId) => host.listSessionAgentEvents(String(sessionId ?? '')));
  electron.ipcMain.handle('testspec:listRawEvents', (_event, params) => host.listRawEvents(record(params)));
  electron.ipcMain.handle('testspec:listRunFileChanges', (_event, runId) => host.listRunFileChanges(String(runId ?? '')));
  electron.ipcMain.handle('testspec:readFilePreview', (_event, filePath) => host.readFilePreview(String(filePath ?? '')));
  electron.ipcMain.handle('testspec:listGoals', () => host.listGoals());
  electron.ipcMain.handle('testspec:getGoalSnapshot', (_event, goalId) => host.getGoalSnapshot(String(goalId ?? '')));
  electron.ipcMain.handle('testspec:createGoal', (_event, params) => host.createGoal(record(params)));
  electron.ipcMain.handle('testspec:startGoal', (_event, goalId) => host.startGoal(String(goalId ?? '')));
  electron.ipcMain.handle('testspec:pauseGoal', (_event, goalId) => host.pauseGoal(String(goalId ?? '')));
  electron.ipcMain.handle('testspec:resumeGoal', (_event, goalId) => host.resumeGoal(String(goalId ?? '')));
  electron.ipcMain.handle('testspec:cancelGoal', (_event, goalId) => host.cancelGoal(String(goalId ?? '')));
  electron.ipcMain.handle('testspec:advanceGoal', (_event, goalId) => host.advanceGoal(String(goalId ?? '')));
  electron.ipcMain.handle('testspec:selectDirectory', async () => {
    const result = await electron.dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
    });
    return result.canceled ? null : result.filePaths[0] ?? null;
  });
  electron.ipcMain.handle('testspec:selectFile', async (_event, options) => {
    const filters = options &&
      typeof options === 'object' &&
      !Array.isArray(options) &&
      Array.isArray((options as { filters?: unknown }).filters)
      ? (options as { filters: unknown[] }).filters
      : undefined;
    const result = await electron.dialog.showOpenDialog({
      properties: ['openFile', 'openDirectory'],
      filters,
    });
    return result.canceled ? null : result.filePaths[0] ?? null;
  });
}

function unregisterIpc(): void {
  for (const channel of [
    'testspec:getAppInfo',
    'testspec:sendMessage',
    'testspec:cancelRun',
    'testspec:getEffectiveConfig',
    'testspec:updateConfig',
    'testspec:updateAgent',
    'testspec:setMasterAgent',
    'testspec:removeAgent',
    'testspec:listAgentTemplates',
    'testspec:addAgentFromTemplate',
    'testspec:getSkill',
    'testspec:listSkills',
    'testspec:importSkill',
    'testspec:updateSkill',
    'testspec:getPrompt',
    'testspec:updatePrompt',
    'testspec:listSessions',
    'testspec:getSession',
    'testspec:updateSessionTitle',
    'testspec:deleteSession',
    'testspec:getSessionMessages',
    'testspec:searchSessions',
    'testspec:listRuns',
    'testspec:getRun',
    'testspec:listRunEvents',
    'testspec:listSessionAgentEvents',
    'testspec:listRawEvents',
    'testspec:listRunFileChanges',
    'testspec:readFilePreview',
    'testspec:listGoals',
    'testspec:getGoalSnapshot',
    'testspec:createGoal',
    'testspec:startGoal',
    'testspec:pauseGoal',
    'testspec:resumeGoal',
    'testspec:cancelGoal',
    'testspec:advanceGoal',
    'testspec:selectDirectory',
    'testspec:selectFile',
  ]) {
    electron.ipcMain.removeHandler(channel);
  }
}

async function maybeRunSmokeCheck(window: InstanceType<typeof electron.BrowserWindow>): Promise<void> {
  if (process.env.TESTSPEC_CLIENT_SMOKE !== '1') {
    return;
  }
  const result = await window.webContents.executeJavaScript<Record<string, unknown>>(`
    new Promise((resolve) => {
      const started = Date.now();
      const check = () => {
        const bodyText = document.body?.innerText || '';
        const activePanel = document.querySelector('.view.active')?.getAttribute('data-panel') || '';
        const statusText = document.getElementById('status')?.textContent || '';
        const disabledActionCount = document.querySelectorAll('.sidebar-action:disabled').length;
        const projectRowCount = document.querySelectorAll('.project-row').length;
        const hasProjectList = Boolean(document.getElementById('projectList'));
        const hasSettingsButton = Boolean(document.getElementById('settingsButton'));
        const hasRunInspectorButton = Boolean(document.getElementById('runInspectorButton'));
        const hasGoalModeButton = Boolean(document.getElementById('goalModeButton'));
        const hasGoalDrawer = Boolean(document.getElementById('goalDrawer'));
        const runInspectorOpen = document.getElementById('runInspectorDrawer')?.classList.contains('open') === true;
        const inspectorCardCount = document.querySelectorAll('[data-inspector-card]').length;
        const inspectorCardToggleCount = document.querySelectorAll('[data-inspector-card] .inspector-card-toggle').length;
        const hasBridge = typeof window.testspec === 'object'
          && typeof window.testspec.sendMessage === 'function'
          && typeof window.testspec.updateConfig === 'function'
          && typeof window.testspec.createGoal === 'function'
          && typeof window.testspec.getGoalSnapshot === 'function';
        const settledPanel = projectRowCount > 0 ? activePanel === 'chat' : activePanel === 'setup';
        const ready = hasBridge &&
          hasProjectList &&
          hasSettingsButton &&
          hasRunInspectorButton &&
          hasGoalModeButton &&
          hasGoalDrawer &&
          statusText.length > 0 &&
          statusText !== '连接中...' &&
          settledPanel;
        if (ready || Date.now() - started > 5000) {
          resolve({
            title: document.title,
            activePanel,
            statusText,
            disabledActionCount,
            projectRowCount,
            hasProjectList,
            hasSettingsButton,
            hasRunInspectorButton,
            hasGoalModeButton,
            hasGoalDrawer,
            runInspectorOpen,
            inspectorCardCount,
            inspectorCardToggleCount,
            hasBridge,
            hasClientTitle: bodyText.includes('TestSpec 客户端'),
            hasSetupCopy: bodyText.includes('初始化工作项目'),
            timedOut: !ready,
          });
          return;
        }
        setTimeout(check, 50);
      };
      check();
    })
  `);
  const screenshotPath = process.env.TESTSPEC_CLIENT_SMOKE_SCREENSHOT;
  if (screenshotPath) {
    fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
    fs.writeFileSync(screenshotPath, (await window.webContents.capturePage()).toPNG());
  }
  const resultPath = process.env.TESTSPEC_CLIENT_SMOKE_FILE;
  if (resultPath) {
    fs.mkdirSync(path.dirname(resultPath), { recursive: true });
    fs.writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`, 'utf-8');
  }
  if (
    result.timedOut ||
    !result.hasBridge ||
    !result.hasProjectList ||
    !result.hasSettingsButton ||
    !result.hasRunInspectorButton ||
    !result.hasGoalModeButton ||
    !result.hasGoalDrawer ||
    (result.activePanel === 'setup' && !result.hasSetupCopy)
  ) {
    throw new Error(`Client smoke check failed: ${JSON.stringify(result)}`);
  }
  electron.app.quit();
}

async function launch(): Promise<void> {
  const projectRoot = argValue('--project-root') ?? process.cwd();
  const host = new ClientRuntimeHost(projectRoot, hasFlag('--trust-project'));
  let quitting = false;
  registerIpc(host);

  const window = new electron.BrowserWindow({
    width: 1320,
    height: 900,
    minWidth: 1080,
    minHeight: 720,
    title: 'TestSpec',
    backgroundColor: '#f5f5f7',
    show: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: path.join(appDir, 'preload.cjs'),
    },
  });

  const unsubscribe = host.on('event', (event) => {
    window.webContents.send('testspec:event', event);
  });

  window.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    void electron.shell.openExternal(targetUrl);
    return { action: 'deny' };
  });

  window.on('closed', () => {
    unsubscribe();
    if (!quitting) {
      electron.app.quit();
    }
  });

  electron.app.on('before-quit', () => {
    quitting = true;
    unregisterIpc();
    unsubscribe();
    host.close();
  });

  await window.loadFile(path.join(appDir, '..', 'renderer', 'index.html'));
  await maybeRunSmokeCheck(window);
}

electron.app.on('window-all-closed', () => {
  electron.app.quit();
});

electron.app.whenReady().then(() => {
  launch().catch((error: unknown) => {
    electron.dialog.showErrorBox('TestSpec Client failed to start', error instanceof Error ? error.message : String(error));
    electron.app.quit();
  });
}).catch((error: unknown) => {
  electron.dialog.showErrorBox('TestSpec Client failed to start', error instanceof Error ? error.message : String(error));
  electron.app.quit();
});
