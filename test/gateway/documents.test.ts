import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { loadGatewayConfig } from '../../src/gateway/config/index.js';
import {
  ensureGatewayPromptOverlay,
  ensureGatewaySkillOverlay,
  resolveGatewayPrompt,
  resolveGatewaySkill,
  updateGatewayAgent,
  addGatewayAgentFromTemplate,
  listGatewayAgentTemplates,
  removeGatewayAgent,
  saveGatewayAgentPrompt,
  updateGatewayConfig,
  updateGatewayPrompt,
  updateGatewaySkill,
} from '../../src/gateway/documents/index.js';

function createProject(configBody: string): string {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-documents-'));
  fs.mkdirSync(path.join(projectRoot, 'testspec'), { recursive: true });
  fs.writeFileSync(path.join(projectRoot, 'testspec', 'config.yaml'), configBody);
  return projectRoot;
}

describe('gateway editable documents', () => {
  let previousXdgConfigHome: string | undefined;
  let xdgConfigHome: string;

  beforeEach(() => {
    previousXdgConfigHome = process.env.XDG_CONFIG_HOME;
    xdgConfigHome = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-documents-xdg-'));
    process.env.XDG_CONFIG_HOME = xdgConfigHome;
  });

  afterEach(() => {
    if (previousXdgConfigHome === undefined) {
      delete process.env.XDG_CONFIG_HOME;
    } else {
      process.env.XDG_CONFIG_HOME = previousXdgConfigHome;
    }
    fs.rmSync(xdgConfigHome, { recursive: true, force: true });
  });

  it('resolves built-in skills and shadows them into project overlays before editing', () => {
    const projectRoot = createProject(`schema: testspec
gateway:
  server:
    dataDir: .testspec/data
`);

    try {
      const config = loadGatewayConfig(projectRoot);
      const builtIn = resolveGatewaySkill(config, 'api-basic-validation');
      expect(builtIn.source).toBe('built-in');
      expect(builtIn.editable).toBe(false);
      expect(builtIn.content).toContain('api-basic-validation');

      const overlay = ensureGatewaySkillOverlay(config, 'api-basic-validation');
      expect(overlay.source).toBe('project');
      expect(overlay.path).toBe(path.join(projectRoot, 'testspec', 'skills', 'api-basic-validation', 'SKILL.md'));
      expect(overlay.content).toBe(builtIn.content);

      const updated = updateGatewaySkill(config, 'api-basic-validation', 'Project override');
      expect(updated.content).toBe('Project override');
      expect(resolveGatewaySkill(config, 'api-basic-validation').source).toBe('project');
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('uses project skill overlays before global overlays', () => {
    const projectRoot = createProject(`schema: testspec
gateway:
  server:
    dataDir: .testspec/data
`);
    const globalSkill = path.join(xdgConfigHome, 'testspec', 'skills', 'custom-skill', 'SKILL.md');
    const projectSkill = path.join(projectRoot, 'testspec', 'skills', 'custom-skill', 'SKILL.md');
    fs.mkdirSync(path.dirname(globalSkill), { recursive: true });
    fs.mkdirSync(path.dirname(projectSkill), { recursive: true });
    fs.writeFileSync(globalSkill, 'Global skill');
    fs.writeFileSync(projectSkill, 'Project skill');

    try {
      const config = loadGatewayConfig(projectRoot);
      expect(resolveGatewaySkill(config, 'custom-skill')).toEqual(expect.objectContaining({
        source: 'project',
        content: 'Project skill',
      }));
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('shadows inline agent prompts into project prompt files and exposes generated prompts', () => {
    const projectRoot = createProject(`schema: testspec
gateway:
  server:
    dataDir: .testspec/data
  masterAgent: testspec-master
  agents:
    testspec-master:
      description: Master
      prompt: Inline master prompt
    spec-reviewer:
      description: Reviewer
      prompt: Reviewer prompt
`);

    try {
      const config = loadGatewayConfig(projectRoot);
      expect(resolveGatewayPrompt(config, 'testspec-master')).toEqual(expect.objectContaining({
        source: 'inline',
        content: 'Inline master prompt',
      }));
      expect(resolveGatewayPrompt(config, 'system').content).toContain('TestSpec runtime service');
      expect(resolveGatewayPrompt(config, 'append').content).toContain('spec-reviewer');

      const overlay = ensureGatewayPromptOverlay(config, 'testspec-master');
      expect(overlay.path).toBe(path.join(projectRoot, 'testspec', 'agents', 'testspec-master.md'));
      expect(overlay.content).toBe('Inline master prompt');

      const reloaded = loadGatewayConfig(projectRoot);
      expect(reloaded.agents['testspec-master'].prompt).toBe('testspec/agents/testspec-master.md');
      expect(resolveGatewayPrompt(reloaded, 'testspec-master').source).toBe('project');

      const updated = updateGatewayPrompt(reloaded, 'testspec-master', 'Updated prompt');
      expect(updated.content).toBe('Updated prompt');
      expect(fs.readFileSync(path.join(projectRoot, 'testspec', 'agents', 'testspec-master.md'), 'utf-8')).toBe('Updated prompt');
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('updateGatewayConfig deep-merges patches and preserves comments', () => {
    const projectRoot = createProject(`schema: testspec
# top-level comment
gateway:
  # server block comment
  server:
    dataDir: .testspec/data
    port: 18789
  masterAgent: testspec-master
  agents:
    testspec-master:
      description: Master
      prompt: testspec/agents/master.md
`);

    try {
      const updated = updateGatewayConfig(projectRoot, {
        server: { port: 19001 },
        claude: { executable: 'claude', defaultArgs: { model: 'sonnet' } },
      });
      expect(updated.server.port).toBe(19001);
      expect(updated.server.dataDir).toBe(path.join(projectRoot, '.testspec', 'data'));
      expect(updated.claude.defaultArgs.model).toBe('sonnet');

      const written = fs.readFileSync(path.join(projectRoot, 'testspec', 'config.yaml'), 'utf-8');
      expect(written).toContain('# top-level comment');
      expect(written).toContain('# server block comment');
      expect(written).toContain('port: 19001');
      expect(written).toContain('model: sonnet');
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('updateGatewayConfig validates candidate config before writing it', () => {
    const projectRoot = createProject(`schema: testspec
gateway:
  server:
    dataDir: .testspec/data
    port: 18789
`);

    try {
      const configPath = path.join(projectRoot, 'testspec', 'config.yaml');
      const before = fs.readFileSync(configPath, 'utf-8');
      expect(() => updateGatewayConfig(projectRoot, {
        server: { port: 'invalid-port' } as never,
      })).toThrow();
      expect(fs.readFileSync(configPath, 'utf-8')).toBe(before);
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('updateGatewayConfig treats undefined patch values as leave-unchanged', () => {
    const projectRoot = createProject(`schema: testspec
# keep me
gateway:
  server:
    dataDir: .testspec/data
  claude:
    defaultArgs:
      model: sonnet
      verbose: true
`);

    try {
      // Browser config form sends `undefined` when an optional field is empty.
      const updated = updateGatewayConfig(projectRoot, {
        claude: { defaultArgs: { model: undefined, permissionMode: 'acceptEdits' } },
      });
      // Existing model is preserved (not wiped to null); permissionMode is set.
      expect(updated.claude.defaultArgs.model).toBe('sonnet');
      expect(updated.claude.defaultArgs.permissionMode).toBe('acceptEdits');
      expect(updated.claude.defaultArgs.verbose).toBe(true);

      const written = fs.readFileSync(path.join(projectRoot, 'testspec', 'config.yaml'), 'utf-8');
      expect(written).toContain('# keep me');
      expect(written).toContain('model: sonnet');
      expect(written).not.toContain('model: null');
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('preserves default master agent when adding the first explicit sub-agent', () => {
    const projectRoot = createProject(`schema: testspec
gateway:
  workspace:
    sharedDir: .testspec/shared
`);

    try {
      const config = loadGatewayConfig(projectRoot);
      expect(config.agents['testspec-master']).toBeTruthy();

      const updated = updateGatewayAgent(config, 'ui-reviewer', {
        description: 'UI reviewer',
        prompt: 'Review UI changes.',
        skills: [],
      });

      expect(updated.agents['testspec-master']).toBeTruthy();
      expect(updated.agents['ui-reviewer']).toEqual(expect.objectContaining({
        description: 'UI reviewer',
        prompt: 'Review UI changes.',
      }));
      expect(updated.agentWorkspaces['ui-reviewer']).toBe(path.join(projectRoot, '.testspec', 'shared', 'agents', 'ui-reviewer'));
      expect(fs.existsSync(path.join(updated.agentWorkspaces['ui-reviewer'], '.claude', 'agents', 'ui-reviewer.md'))).toBe(true);

      const written = fs.readFileSync(path.join(projectRoot, 'testspec', 'config.yaml'), 'utf-8');
      expect(written).toContain('testspec-master:');
      expect(written).toContain('ui-reviewer:');
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('ensureGatewayPromptOverlay preserves comments when shadowing an inline prompt', () => {
    const projectRoot = createProject(`schema: testspec
# header comment
gateway:
  server:
    dataDir: .testspec/data
  masterAgent: testspec-master
  agents:
    testspec-master:
      description: Master
      prompt: Inline master prompt
`);

    try {
      const config = loadGatewayConfig(projectRoot);
      ensureGatewayPromptOverlay(config, 'testspec-master');
      const written = fs.readFileSync(path.join(projectRoot, 'testspec', 'config.yaml'), 'utf-8');
      expect(written).toContain('# header comment');
      expect(written).toContain('prompt: testspec/agents/testspec-master.md');
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('ensureGatewayPromptOverlay skips rewriting config when the prompt already points at the overlay', () => {
    const projectRoot = createProject(`schema: testspec
# keep me
gateway:
  server:
    dataDir: .testspec/data
  masterAgent: testspec-master
  agents:
    testspec-master:
      description: Master
      prompt: testspec/agents/testspec-master.md
`);
    fs.mkdirSync(path.join(projectRoot, 'testspec', 'agents'), { recursive: true });
    fs.writeFileSync(path.join(projectRoot, 'testspec', 'agents', 'testspec-master.md'), 'Existing overlay');

    try {
      const config = loadGatewayConfig(projectRoot);
      const before = fs.readFileSync(path.join(projectRoot, 'testspec', 'config.yaml'), 'utf-8');
      const overlay = ensureGatewayPromptOverlay(config, 'testspec-master');
      const after = fs.readFileSync(path.join(projectRoot, 'testspec', 'config.yaml'), 'utf-8');
      expect(overlay.content).toBe('Existing overlay');
      expect(after).toBe(before);
      expect(after).toContain('# keep me');
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('lists base agent templates and adds one to the active team with generated workspace dirs', () => {
    const projectRoot = createProject(`schema: testspec
gateway:
  activeProject: alpha
  workProjects:
    alpha:
      workDir: .testspec/workspaces/alpha
  masterAgent: testspec-master
  agentTemplates:
    api-executor-agent:
      description: API executor
      prompt: testspec/agents/api-executor-agent.md
      skills:
        - api-case-execution
  agents:
    testspec-master:
      description: Master
      prompt: testspec/agents/master.md
`);

    try {
      const config = loadGatewayConfig(projectRoot);
      expect(listGatewayAgentTemplates(config)).toEqual([
        expect.objectContaining({
          name: 'api-executor-agent',
          configured: false,
          skills: ['api-case-execution'],
        }),
      ]);

      const updated = addGatewayAgentFromTemplate(config, 'api-executor-agent');
      expect(updated.agents['api-executor-agent']).toEqual(expect.objectContaining({
        description: 'API executor',
        prompt: 'testspec/agents/api-executor-agent.md',
        skills: ['api-case-execution'],
      }));
      expect(updated.agentWorkspaces['api-executor-agent']).toBe(path.join(
        projectRoot,
        '.testspec',
        'workspaces',
        'alpha',
        'agents',
        'api-executor-agent'
      ));
      expect(fs.existsSync(updated.agentWorkspaces['api-executor-agent'])).toBe(true);
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('registers plugged sub-agents into the master agent delegation section', () => {
    const projectRoot = createProject(`schema: testspec
gateway:
  activeProject: alpha
  workProjects:
    alpha:
      workDir: .testspec/workspaces/alpha
  masterAgent: testspec-master
  agentTemplates:
    api-executor-agent:
      description: API executor
      prompt: testspec/agents/api-executor-agent.md
      skills:
        - api-case-execution
  agents:
    testspec-master:
      description: Master
      prompt: testspec/agents/master.md
`);
    fs.mkdirSync(path.join(projectRoot, 'testspec', 'agents'), { recursive: true });
    fs.writeFileSync(path.join(projectRoot, 'testspec', 'agents', 'master.md'), '# Master\n\n## Mission\n\nCoordinate work.\n');
    fs.writeFileSync(path.join(projectRoot, 'testspec', 'agents', 'api-executor-agent.md'), '# API Executor\n');

    try {
      const config = loadGatewayConfig(projectRoot);
      const updated = addGatewayAgentFromTemplate(config, 'api-executor-agent');
      const masterPrompt = fs.readFileSync(path.join(projectRoot, 'testspec', 'agents', 'master.md'), 'utf-8');
      expect(masterPrompt).toContain('## Delegation Model');
      expect(masterPrompt).toContain('`api-executor-agent`: API executor');
      expect(updated.agents['api-executor-agent']).toBeDefined();

      const afterRemoval = removeGatewayAgent(updated, 'api-executor-agent');
      const masterPromptAfterRemoval = fs.readFileSync(path.join(projectRoot, 'testspec', 'agents', 'master.md'), 'utf-8');
      expect(masterPromptAfterRemoval).not.toContain('`api-executor-agent`: API executor');
      expect(afterRemoval.agents['api-executor-agent']).toBeUndefined();
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('writes prompt content to a newly selected path before updating config', () => {
    const projectRoot = createProject(`schema: testspec
gateway:
  masterAgent: testspec-master
  agents:
    testspec-master:
      description: Master
      prompt: testspec/agents/master.md
`);
    fs.mkdirSync(path.join(projectRoot, 'testspec', 'agents'), { recursive: true });
    fs.writeFileSync(path.join(projectRoot, 'testspec', 'agents', 'master.md'), '# Old master\n');
    fs.mkdirSync(path.join(projectRoot, 'testspec', 'agents'), { recursive: true });

    try {
      const config = loadGatewayConfig(projectRoot);
      const nextPath = 'testspec/agents/master-v2.md';
      const result = saveGatewayAgentPrompt(config, 'testspec-master', '# New master\n', { promptPath: nextPath });
      expect(result.config.agents['testspec-master'].prompt).toBe(nextPath);
      expect(fs.readFileSync(path.join(projectRoot, nextPath), 'utf-8')).toBe('# New master\n');
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });
});
