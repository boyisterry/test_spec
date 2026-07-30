import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { ClientRuntimeHost } from '../../src/client/app/runtime-host.js';
import type { ResolvedGatewayConfig } from '../../src/gateway/config/index.js';
import type { RuntimeEvent } from '../../src/gateway/service/index.js';

function makeProject(): string {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-desktop-client-'));
  fs.mkdirSync(path.join(projectRoot, 'testspec'), { recursive: true });
  fs.writeFileSync(path.join(projectRoot, 'testspec', 'config.yaml'), [
    'schema: testspec',
    'gateway:',
    '  server:',
    '    dataDir: .testspec/data',
    '',
  ].join('\n'));
  return projectRoot;
}

describe('desktop client runtime host', () => {
  const roots: string[] = [];

  afterEach(() => {
    for (const root of roots.splice(0)) {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('reports setup required until a work project directory is configured', async () => {
    const projectRoot = makeProject();
    roots.push(projectRoot);
    const host = new ClientRuntimeHost(projectRoot, true);

    try {
      expect(host.getAppInfo()).toEqual(expect.objectContaining({
        projectRoot,
        needsSetup: true,
      }));
      expect(() => host.sendMessage({ prompt: 'hello' })).toThrow(/work project directory/);

      const config = host.updateConfig({
        activeProject: 'client-local',
        workProjects: {
          'client-local': {
            rootDir: '.testspec/workspaces/client-local',
            workDir: '.testspec/workspaces/client-local',
            addDirs: ['.'],
          },
        },
        workspace: {
          cwd: '.testspec/workspaces/client-local',
          sharedDir: '.testspec/workspaces/client-local',
          addDirs: ['.'],
        },
      }) as ResolvedGatewayConfig;

      expect(config.workspace.sharedDirConfigured).toBe(true);
      expect(host.getAppInfo().needsSetup).toBe(false);
      expect(config.agentWorkspaces['testspec-master']).toBe(path.join(
        projectRoot,
        '.testspec',
        'workspaces',
        'client-local',
        'agents',
        'testspec-master'
      ));
      expect(fs.existsSync(config.workspace.sharedDir)).toBe(true);
      expect(fs.existsSync(config.workspace.runDir)).toBe(true);
      expect(fs.existsSync(config.agentWorkspaces['testspec-master'])).toBe(true);
    } finally {
      host.close();
    }
  });

  it('keeps an active run subscribed and cancellable when agent configuration changes', async () => {
    const projectRoot = makeProject();
    roots.push(projectRoot);
    const fakeClaude = path.join(projectRoot, 'slow-claude.mjs');
    fs.writeFileSync(fakeClaude, '#!/usr/bin/env node\nsetInterval(() => {}, 1000);\n');
    fs.chmodSync(fakeClaude, 0o755);
    const host = new ClientRuntimeHost(projectRoot, true);

    try {
      host.updateConfig({
        activeProject: 'client-local',
        workProjects: {
          'client-local': {
            rootDir: '.testspec/workspaces/client-local',
            addDirs: ['.'],
          },
        },
        claude: {
          executable: fakeClaude,
        },
      });
      const terminalEvent = new Promise<RuntimeEvent>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Timed out waiting for cancelled run')), 5000);
        const unsubscribe = host.on('event', (event) => {
          if (event.type === 'run.cancelled') {
            clearTimeout(timeout);
            unsubscribe();
            resolve(event);
          }
        });
      });

      const handle = host.sendMessage({ prompt: 'long task' });
      host.updateAgent({
        agentName: 'testspec-master',
        description: 'Updated master',
        prompt: 'Coordinate the team.',
        skills: [],
      });

      await expect(host.cancelRun(handle.runId)).resolves.toEqual({ cancelled: true });
      await expect(terminalEvent).resolves.toEqual(expect.objectContaining({
        type: 'run.cancelled',
        runId: handle.runId,
      }));
    } finally {
      host.close();
    }
  });

  it('creates and queries persisted orchestration goals through the desktop host', async () => {
    const projectRoot = makeProject();
    roots.push(projectRoot);
    const host = new ClientRuntimeHost(projectRoot, true);
    try {
      host.updateConfig({
        activeProject: 'goal-local',
        workProjects: { 'goal-local': { rootDir: '.testspec/workspaces/goal-local', addDirs: ['.'] } },
      });
      const goal = await host.createGoal({ objective: 'Complete a reviewed test workflow.' });
      expect(host.listGoals()).toEqual([expect.objectContaining({ id: goal.id, status: 'draft' })]);
      expect(host.getGoalSnapshot(goal.id)).toEqual(expect.objectContaining({
        goal: expect.objectContaining({ objective: 'Complete a reviewed test workflow.' }),
        steps: [], gates: [], findings: [],
      }));
      await expect(host.cancelGoal(goal.id)).resolves.toEqual(expect.objectContaining({ status: 'cancelled' }));
    } finally {
      host.close();
    }
  });
});

describe('desktop client source contracts', () => {
  it('loads a local renderer through preload IPC instead of the browser gateway UI', () => {
    const main = fs.readFileSync(path.join(process.cwd(), 'src/client/app/main.ts'), 'utf-8');
    const renderer = fs.readFileSync(path.join(process.cwd(), 'src/client/renderer/app.ts'), 'utf-8');
    const html = fs.readFileSync(path.join(process.cwd(), 'src/client/renderer/index.html'), 'utf-8');

    expect(main).toContain('loadFile');
    expect(main).toContain('preload.cjs');
    expect(main).toContain('testspec:sendMessage');
    expect(main).toContain('testspec:listRunFileChanges');
    expect(main).toContain('testspec:readFilePreview');
    expect(main).toContain('testspec:updateSessionTitle');
    expect(main).toContain('testspec:deleteSession');
    expect(main).toContain('testspec:createGoal');
    expect(main).toContain('testspec:getGoalSnapshot');
    expect(main).not.toContain('testspec:call');
    expect(main).not.toContain('loadURL');
    expect(main).not.toContain('startGatewayServer');
    expect(main).not.toContain('createGatewayBootstrapToken');

    expect(renderer).toContain('DesktopRuntimeClient');
    expect(renderer).not.toContain('BrowserRpcRuntimeClient');
    expect(renderer).not.toContain('bootstrapToken');
    expect(renderer).not.toContain('WebSocket');

    expect(html).toContain('./app.js');
    expect(html).toContain('./styles.css');
    expect(html).toContain('projectList');
    expect(html).toContain('newChatButton');
    expect(html).toContain('newProjectButton');
    expect(html).toContain('settingsButton');
    expect(html).toContain('settingsDrawer');
    expect(html).toContain('runInspectorButton');
    expect(html).toContain('runInspectorDrawer');
    expect(html).toContain('goalModeButton');
    expect(html).toContain('goalDrawer');
    expect(html).toContain('data-inspector-card');
    expect(html).toContain('inspector-card-toggle');
    expect(html).toContain('inspector-card-content');
    expect(html).toContain('data-settings-panel="team"');
    expect(html).toContain('data-settings-panel="agents"');
    expect(html).toContain('data-settings-panel="config"');
    expect(html).not.toContain('data-view="agents"');
    expect(html).not.toContain('data-view="runs"');
    expect(html).not.toContain('data-view="config"');
    expect(html).not.toContain('data-view="skills"');
    expect(html).not.toContain('/client/web/');
  });

  it('renders agent rows and bound skill details as interactive content', () => {
    const renderer = fs.readFileSync(path.join(process.cwd(), 'src/client/renderer/app.ts'), 'utf-8');
    const html = fs.readFileSync(path.join(process.cwd(), 'src/client/renderer/index.html'), 'utf-8');
    const css = fs.readFileSync(path.join(process.cwd(), 'src/client/renderer/styles.css'), 'utf-8');

    expect(html).toContain('agentSkillDetails');
    expect(html).toContain('此智能体未绑定专属技能');
    expect(html).toContain('agentPromptPath');
    expect(html).toContain('agentPromptContent');
    expect(html).toContain('newAgentButton');
    expect(html).toContain('保存后名称不可修改');
    expect(html).toContain('teamAvailableAgents');
    expect(html).toContain('teamResponsibilities');
    expect(html).toContain('agentModel');
    expect(html).toContain('agentPermissionMode');
    expect(html).toContain('agentEffort');
    expect(html).toContain('agentExtraArgs');
    expect(html).toContain('configEnforceReview');
    expect(html).toContain('configReviewerAgent');
    expect(html).toContain('configPassPattern');
    expect(renderer).toContain('renderAgentSkillDetails');
    expect(renderer).toContain('assistantMessageLabel');
    expect(renderer).toContain('historicalAssistantLabel');
    expect(renderer).toContain('runtimeEventAgentName');
    expect(renderer).toContain('node.dataset.label');
    expect(renderer).toContain('editingAgentId');
    expect(renderer).toContain('startNewAgentEdit');
    expect(renderer).toContain('setAgentNameEditable');
    expect(renderer).toContain('getCurrentTeamResponsibilities');
    expect(renderer).toContain('client.getPrompt');
    expect(renderer).toContain('renderProjectSpaces');
    expect(renderer).toContain('refreshSidebarSessionTitles');
    expect(renderer).toContain('sessionProjectName');
    expect(renderer).toContain('project-session-row');
    expect(renderer).toContain('createSessionMenu');
    expect(renderer).toContain('editSessionTitle');
    expect(renderer).toContain('deleteSession');
    expect(renderer).toContain('switchWorkProject');
    expect(renderer).toContain('openSettings');
    expect(renderer).toContain('openRunInspector');
    expect(renderer).toContain('renderRunInspector');
    expect(renderer).toContain('renderGoalSnapshot');
    expect(renderer).toContain('client.createGoal');
    expect(renderer).toContain('setRawEvents');
    expect(renderer).toContain('renderInspectorAgentSummaries(agentSummaries)');
    expect(renderer).toContain("document.querySelectorAll<HTMLElement>('[data-inspector-card]')");
    expect(renderer).toContain('normalizeRawEventForInspector');
    expect(renderer).toContain('client.listRunFileChanges(runId)');
    expect(renderer).toContain('client.readFilePreview(change.absolutePath)');
    expect(renderer).toContain('client.getSkill(skillId)');
    expect(renderer).toContain("document.createElement('details')");
    expect(renderer).toContain('readAgentArgsForm');
    expect(renderer).toContain('在技能编辑器中打开');
    expect(renderer).not.toContain('elements.rawEvents.textContent = JSON.stringify(rawEvents, null, 2);');
    expect(css).toContain('.skill-detail-list');
    expect(css).toContain('.skill-chip-list');
    expect(css).toContain('.project-session-list');
    expect(css).toContain('.project-session-entry');
    expect(css).toContain('.project-session-row.active');
    expect(css).toContain('.session-menu-trigger');
    expect(css).toContain('.session-menu');
    expect(css).toContain('content: attr(data-label)');
    expect(css).not.toContain("content: '模型'");
    expect(css).toContain('.inspector-card.collapsed');
    expect(css).toContain('.inspector-agent-summary');
    expect(css).toContain('flex-direction: column');
  });

  it('build output contains desktop renderer and browser web console assets', () => {
    expect(fs.existsSync(path.join(process.cwd(), 'dist/client/app/preload.cjs'))).toBe(true);
    expect(fs.existsSync(path.join(process.cwd(), 'dist/client/renderer/index.html'))).toBe(true);
    expect(fs.existsSync(path.join(process.cwd(), 'dist/client/renderer/app.js'))).toBe(true);
    expect(fs.existsSync(path.join(process.cwd(), 'dist/client/web/index.html'))).toBe(true);
    expect(fs.existsSync(path.join(process.cwd(), 'dist/client/web/app.js'))).toBe(true);
    expect(fs.existsSync(path.join(process.cwd(), 'dist/client/core/browser-rpc-client.js'))).toBe(true);
  });
});
