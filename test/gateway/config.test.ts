import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { assertGatewaySharedDirConfigured, loadGatewayConfig } from '../../src/gateway/config/index.js';
import { readProjectConfig } from '../../src/core/project-config.js';

describe('gateway config', () => {
  it('loads gateway settings from testspec/config.yaml and resolves paths', () => {
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-config-'));
    fs.mkdirSync(path.join(projectRoot, 'testspec'), { recursive: true });
    fs.writeFileSync(
      path.join(projectRoot, 'testspec', 'config.yaml'),
      `schema: testspec
gateway:
  server:
    port: 19001
    dataDir: .testspec/data
  workspace:
    cwd: app
    sharedDir: .testspec/shared
    runDir: .testspec/runs
    addDirs:
      - .
      - docs
  masterAgent: testspec-master
  agents:
    testspec-master:
      description: Master agent
      prompt: testspec/agents/master.md
`
    );

    try {
      const config = loadGatewayConfig(projectRoot);

      expect(config.server.port).toBe(19001);
      expect(config.server.dataDir).toBe(path.join(projectRoot, '.testspec', 'data'));
      expect(config.workspace.cwd).toBe(path.join(projectRoot, 'app'));
      expect(config.workspace.sharedDir).toBe(path.join(projectRoot, '.testspec', 'shared'));
      expect(config.workspace.sharedDirConfigured).toBe(true);
      expect(config.workspace.runDir).toBe(path.join(projectRoot, '.testspec', 'runs'));
      expect(config.workspace.addDirs).toEqual([
        projectRoot,
        path.join(projectRoot, 'docs'),
      ]);
      expect(config.masterAgent).toBe('testspec-master');
      expect(config.agentWorkspaces['testspec-master']).toBe(path.join(projectRoot, '.testspec', 'shared', 'agents', 'testspec-master'));

      const projectConfig = readProjectConfig(projectRoot);
      expect(projectConfig?.gateway).toBeTruthy();
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('rejects missing master agent definitions', () => {
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-config-'));
    fs.mkdirSync(path.join(projectRoot, 'testspec'), { recursive: true });
    fs.writeFileSync(
      path.join(projectRoot, 'testspec', 'config.yaml'),
      `schema: testspec
gateway:
  masterAgent: missing
  agents:
    other:
      description: Other
      prompt: noop
`
    );

    try {
      expect(() => loadGatewayConfig(projectRoot)).toThrow(/masterAgent "missing" is not defined/);
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('deep merges CLI overrides without dropping configured server fields', () => {
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-config-'));
    fs.mkdirSync(path.join(projectRoot, 'testspec'), { recursive: true });
    fs.writeFileSync(
      path.join(projectRoot, 'testspec', 'config.yaml'),
      `schema: testspec
gateway:
  server:
    host: 127.0.0.2
    port: 19001
    dataDir: .testspec/data
  masterAgent: testspec-master
  agents:
    testspec-master:
      description: Master agent
      prompt: testspec/agents/master.md
`
    );

    try {
      const config = loadGatewayConfig(projectRoot, { server: { port: 19002 } });

      expect(config.server.host).toBe('127.0.0.2');
      expect(config.server.port).toBe(19002);
      expect(config.server.dataDir).toBe(path.join(projectRoot, '.testspec', 'data'));
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('resolves active work projects as the runtime workspace and default agent directories', () => {
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-config-'));
    fs.mkdirSync(path.join(projectRoot, 'testspec'), { recursive: true });
    fs.writeFileSync(
      path.join(projectRoot, 'testspec', 'config.yaml'),
      `schema: testspec
gateway:
  server:
    dataDir: .testspec/data
  activeProject: alpha
  workProjects:
    alpha:
      rootDir: .testspec/workspaces/alpha
      addDirs:
        - docs
  masterAgent: testspec-master
  agents:
    testspec-master:
      description: Master agent
      prompt: testspec/agents/master.md
    worker:
      description: Worker
      prompt: testspec/agents/worker.md
`
    );

    try {
      const config = loadGatewayConfig(projectRoot);

      expect(config.workspace.sharedDir).toBe(path.join(projectRoot, '.testspec', 'workspaces', 'alpha'));
      expect(config.workspace.cwd).toBe(path.join(projectRoot, '.testspec', 'workspaces', 'alpha'));
      expect(config.workspace.runDir).toBe(path.join(projectRoot, '.testspec', 'workspaces', 'alpha', 'runs'));
      expect(config.workspace.addDirs).toEqual([
        path.join(projectRoot, '.testspec', 'workspaces', 'alpha'),
        path.join(projectRoot, 'docs'),
      ]);
      expect(config.agentWorkspaces['testspec-master']).toBe(path.join(projectRoot, '.testspec', 'workspaces', 'alpha', 'agents', 'testspec-master'));
      expect(config.agentWorkspaces.worker).toBe(path.join(projectRoot, '.testspec', 'workspaces', 'alpha', 'agents', 'worker'));
      expect(config.activeWorkProject).toEqual(expect.objectContaining({
        name: 'alpha',
        rootDir: path.join(projectRoot, '.testspec', 'workspaces', 'alpha'),
        workDir: path.join(projectRoot, '.testspec', 'workspaces', 'alpha'),
      }));
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('requires explicit sharedDir before runtime startup', () => {
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-config-'));
    fs.mkdirSync(path.join(projectRoot, 'testspec'), { recursive: true });
    fs.writeFileSync(
      path.join(projectRoot, 'testspec', 'config.yaml'),
      `schema: testspec
gateway:
  server:
    dataDir: .testspec/data
`
    );

    try {
      const config = loadGatewayConfig(projectRoot);
      expect(config.workspace.sharedDirConfigured).toBe(false);
      expect(() => assertGatewaySharedDirConfigured(config)).toThrow(/work project directory must be explicitly configured/);
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });
});
