import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { loadGatewayConfig } from '../../src/gateway/config/index.js';
import {
  cleanupGatewayRuntimeDirs,
  DEFAULT_RUNTIME_TTL_MS,
  materializeGatewayRuntime,
} from '../../src/gateway/materializer/index.js';

describe('materializeGatewayRuntime', () => {
  let previousXdgConfigHome: string | undefined;

  beforeEach(() => {
    previousXdgConfigHome = process.env.XDG_CONFIG_HOME;
  });

  afterEach(() => {
    if (previousXdgConfigHome === undefined) {
      delete process.env.XDG_CONFIG_HOME;
    } else {
      process.env.XDG_CONFIG_HOME = previousXdgConfigHome;
    }
  });

  it('materializes agents, prompts, and skill overlays into a runtime directory', async () => {
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-materializer-'));
    const xdgConfigHome = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-xdg-'));
    process.env.XDG_CONFIG_HOME = xdgConfigHome;

    fs.mkdirSync(path.join(projectRoot, 'testspec', 'agents'), { recursive: true });
    fs.mkdirSync(path.join(projectRoot, 'testspec', 'skills', 'custom-skill'), { recursive: true });
    fs.writeFileSync(path.join(projectRoot, 'testspec', 'agents', 'master.md'), 'Master prompt');
    fs.writeFileSync(path.join(projectRoot, 'testspec', 'agents', 'reviewer.md'), 'Reviewer prompt');
    fs.writeFileSync(path.join(projectRoot, 'testspec', 'skills', 'custom-skill', 'SKILL.md'), 'Custom skill');
    fs.writeFileSync(
      path.join(projectRoot, 'testspec', 'config.yaml'),
      `schema: testspec
gateway:
  server:
    dataDir: .testspec/data
  workspace:
    sharedDir: .testspec/shared
  masterAgent: testspec-master
  agents:
    testspec-master:
      description: Master
      prompt: testspec/agents/master.md
      skills:
        - custom-skill
    spec-reviewer:
      description: Reviewer
      prompt: testspec/agents/reviewer.md
      skills:
        - custom-skill
      args:
        model: reviewer-model
        permissionMode: auto
        effort: high
`
    );

    try {
      const config = loadGatewayConfig(projectRoot);
      const runtime = await materializeGatewayRuntime(config, 'run-1');

      expect(fs.readFileSync(path.join(runtime.agentsDir, 'testspec-master.md'), 'utf-8')).toContain('Master prompt');
      expect(fs.readFileSync(path.join(runtime.agentsDir, 'testspec-master.md'), 'utf-8')).toContain('custom-skill');
      expect(fs.readFileSync(path.join(runtime.agentsDir, 'spec-reviewer.md'), 'utf-8')).toContain('Reviewer prompt');
      expect(fs.readFileSync(path.join(runtime.agentsDir, 'spec-reviewer.md'), 'utf-8')).toContain('model: "reviewer-model"');
      expect(fs.readFileSync(path.join(runtime.agentsDir, 'spec-reviewer.md'), 'utf-8')).toContain('permissionMode: "auto"');
      expect(fs.readFileSync(path.join(runtime.agentsDir, 'spec-reviewer.md'), 'utf-8')).toContain('effort: "high"');
      expect(fs.readFileSync(path.join(runtime.agentsDir, 'spec-reviewer.md'), 'utf-8')).toContain('skills: ["custom-skill"]');
      expect(fs.readFileSync(path.join(runtime.agentsDir, 'spec-reviewer.md'), 'utf-8')).toContain('disallowedTools: ["Skill"]');
      expect(fs.readFileSync(path.join(runtime.agentsDir, 'spec-reviewer.md'), 'utf-8')).toContain(path.join(projectRoot, '.testspec', 'shared', 'agents', 'spec-reviewer'));
      expect(fs.readFileSync(path.join(runtime.agentsDir, 'spec-reviewer.md'), 'utf-8')).toContain('Required Startup Reading');
      expect(fs.readFileSync(runtime.systemPromptPath, 'utf-8')).toContain('TestSpec runtime service');
      expect(fs.readFileSync(runtime.systemPromptPath, 'utf-8')).toContain('.claude/skills/*/SKILL.md');
      expect(fs.readFileSync(runtime.appendPromptPath, 'utf-8')).toContain('spec-reviewer');
      expect(fs.readFileSync(path.join(runtime.skillsDir, 'custom-skill', 'SKILL.md'), 'utf-8')).toBe('Custom skill');
      expect(fs.readFileSync(path.join(runtime.agentSkillsDir, 'spec-reviewer', 'custom-skill', 'SKILL.md'), 'utf-8')).toBe('Custom skill');
      expect(fs.existsSync(path.join(projectRoot, '.testspec', 'shared', 'agents', 'testspec-master'))).toBe(true);
      const reviewerWorkspace = path.join(projectRoot, '.testspec', 'shared', 'agents', 'spec-reviewer');
      expect(fs.existsSync(reviewerWorkspace)).toBe(true);
      expect(fs.readFileSync(path.join(reviewerWorkspace, '.claude', 'agents', 'spec-reviewer.md'), 'utf-8')).toContain('Reviewer prompt');
      expect(fs.existsSync(path.join(reviewerWorkspace, '.claude', 'agents', 'testspec-master.md'))).toBe(true);
      const masterWorkspace = path.join(projectRoot, '.testspec', 'shared', 'agents', 'testspec-master');
      expect(fs.existsSync(path.join(masterWorkspace, '.claude', 'agents', 'spec-reviewer.md'))).toBe(true);
      expect(fs.readFileSync(path.join(reviewerWorkspace, '.claude', 'skills', 'custom-skill', 'SKILL.md'), 'utf-8')).toBe('Custom skill');
      const manifest = JSON.parse(fs.readFileSync(runtime.agentManifestPath, 'utf-8'));
      expect(manifest.masterAgent).toBe('testspec-master');
      expect(manifest.sharedDir).toBe(path.join(projectRoot, '.testspec', 'shared'));
      expect(manifest.agents['spec-reviewer']).toEqual(expect.objectContaining({
        cwd: reviewerWorkspace,
        skills: ['custom-skill'],
      }));
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
      fs.rmSync(xdgConfigHome, { recursive: true, force: true });
    }
  });

  it('cleans expired runtime directories while preserving current and fresh runs', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-runtime-cleanup-'));
    const runtimeRoot = path.join(dataDir, 'runtime');
    const oldRun = path.join(runtimeRoot, 'old-run');
    const freshRun = path.join(runtimeRoot, 'fresh-run');
    const currentRun = path.join(runtimeRoot, 'current-run');
    const now = Date.now();

    fs.mkdirSync(oldRun, { recursive: true });
    fs.mkdirSync(freshRun, { recursive: true });
    fs.mkdirSync(currentRun, { recursive: true });
    const expired = new Date(now - DEFAULT_RUNTIME_TTL_MS - 1000);
    fs.utimesSync(oldRun, expired, expired);
    fs.utimesSync(currentRun, expired, expired);

    try {
      await expect(cleanupGatewayRuntimeDirs(dataDir, {
        now,
        keepRunIds: ['current-run'],
      })).resolves.toBe(1);

      expect(fs.existsSync(oldRun)).toBe(false);
      expect(fs.existsSync(freshRun)).toBe(true);
      expect(fs.existsSync(currentRun)).toBe(true);
    } finally {
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });
});
