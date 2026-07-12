import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

import { loadGatewayConfig } from '../../../src/gateway/config/index.js';
import { GatewayRunController, GatewaySessionConflictError } from '../../../src/gateway/orchestrator/index.js';
import { GatewaySqliteStore } from '../../../src/gateway/store/index.js';
import {
  createGatewayProject,
  fakeClaudeEnv,
  waitForFile,
} from '../helpers/fake-claude.js';

function withFakeClaudeEnv(env: NodeJS.ProcessEnv, run: () => Promise<void>): Promise<void> {
  const previous: Record<string, string | undefined> = {};
  for (const key of Object.keys(env)) {
    previous[key] = process.env[key];
    process.env[key] = env[key];
  }
  return run().finally(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });
}

describe('gateway runtime contracts', () => {
  it('design §4.3: persists one user turn and one assistant turn for user echo + delta + full message', async () => {
    const { projectRoot } = createGatewayProject({ prefix: 'testspec-gateway-contract-' });

    try {
      await withFakeClaudeEnv(fakeClaudeEnv({
        lines: [
          { type: 'user', content: 'review spec' },
          { type: 'assistant_delta', agentName: 'spec-reviewer', delta: { text: 'review ' } },
          { type: 'assistant_delta', agentName: 'spec-reviewer', delta: { text: 'complete' } },
          { type: 'assistant', content: 'review complete' },
          { type: 'result', subtype: 'success' },
        ],
      }), async () => {
        const controller = new GatewayRunController();
        const result = await controller.run({
          projectRoot,
          prompt: 'review spec',
          sessionId: 'session-contract',
          trustProject: true,
        });

        expect(result.status).toBe('completed');

        const config = loadGatewayConfig(projectRoot);
        const store = new GatewaySqliteStore(path.join(config.server.dataDir, 'gateway.db'));
        try {
          const messages = store.listMessages('session-contract');
          expect(messages).toEqual([
            expect.objectContaining({ role: 'user', content: 'review spec' }),
            expect.objectContaining({ role: 'assistant', content: 'review complete' }),
          ]);
          expect(store.listAgentEvents(result.runId)).toEqual([
            expect.objectContaining({
              agentName: 'spec-reviewer',
              eventKind: 'message',
              content: 'review complete',
            }),
            expect.objectContaining({ eventKind: 'completed' }),
          ]);
        } finally {
          store.close();
        }
      });
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('design §5: rejects concurrent runs for the same session in one process', async () => {
    const { projectRoot } = createGatewayProject({ prefix: 'testspec-gateway-contract-' });

    try {
      const startedFile = path.join(projectRoot, '.testspec', 'fake-started');
      await withFakeClaudeEnv(fakeClaudeEnv({ startedFile, startDelayMs: 250 }), async () => {
        const controller = new GatewayRunController();
        const run = controller.run({
          projectRoot,
          prompt: 'hold session',
          sessionId: 'session-lock',
          trustProject: true,
        });

        await waitForFile(startedFile);
        await expect(controller.run({
          projectRoot,
          prompt: 'conflicting message',
          sessionId: 'session-lock',
          trustProject: true,
        })).rejects.toBeInstanceOf(GatewaySessionConflictError);

        await expect(run).resolves.toEqual(expect.objectContaining({ status: 'completed' }));
      });
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('design §3.3: CLI-style port override preserves configured server siblings', () => {
    const { projectRoot } = createGatewayProject({
      prefix: 'testspec-gateway-contract-',
      host: '127.0.0.2',
      dataDir: '.testspec/custom-data',
      port: 19001,
    });

    try {
      const config = loadGatewayConfig(projectRoot, { server: { port: 19002 } });

      expect(config.server.host).toBe('127.0.0.2');
      expect(config.server.port).toBe(19002);
      expect(config.server.dataDir).toBe(path.join(projectRoot, '.testspec', 'custom-data'));
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('dispatches the selected agent with its generated workspace and per-agent Claude args', async () => {
    const { projectRoot } = createGatewayProject({ prefix: 'testspec-gateway-contract-' });
    const argvPath = path.join(projectRoot, '.testspec', 'fake-argv.json');
    const fakeClaude = path.join(projectRoot, 'argv-claude.mjs');
    fs.writeFileSync(
      fakeClaude,
      `#!/usr/bin/env node
import * as fs from 'node:fs';
import * as path from 'node:path';
fs.mkdirSync(path.dirname(${JSON.stringify(argvPath)}), { recursive: true });
fs.writeFileSync(${JSON.stringify(argvPath)}, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd() }, null, 2));
console.log(JSON.stringify({ type: 'assistant_delta', delta: { text: 'ok' } }));
console.log(JSON.stringify({ type: 'result', subtype: 'success' }));
`
    );
    fs.chmodSync(fakeClaude, 0o755);
    fs.writeFileSync(
      path.join(projectRoot, 'testspec', 'config.yaml'),
      `schema: testspec
gateway:
  server:
    dataDir: .testspec/data
  claude:
    executable: ${JSON.stringify(fakeClaude)}
    defaultArgs:
      outputFormat: stream-json
      verbose: true
      includePartialMessages: true
      permissionMode: acceptEdits
      model: global-model
    extraArgs:
      - --global-flag
  workspace:
    cwd: .
    sharedDir: .testspec/shared
    runDir: .testspec/runs
    addDirs:
      - .
  masterAgent: testspec-master
  agents:
    testspec-master:
      description: Master
      prompt: Master prompt
    model-agent:
      description: Model-specific worker
      prompt: Model worker prompt
      skills: []
      args:
        model: agent-model
        permissionMode: plan
        effort: high
        extraArgs:
          - --agent-flag
`
    );

    try {
      const controller = new GatewayRunController();
      const result = await controller.run({
        projectRoot,
        prompt: 'use model agent',
        agent: 'model-agent',
        sessionId: 'session-agent-args',
        trustProject: true,
      });

      expect(result.status).toBe('completed');
      const observed = JSON.parse(fs.readFileSync(argvPath, 'utf-8')) as { argv: string[]; cwd: string };
      expect(fs.realpathSync(observed.cwd)).toBe(fs.realpathSync(path.join(
        projectRoot,
        '.testspec',
        'shared',
        'agents',
        'model-agent'
      )));
      expect(observed.argv).toEqual(expect.arrayContaining([
        '--agent',
        'model-agent',
        '--model',
        'agent-model',
        '--permission-mode',
        'plan',
        '--effort',
        'high',
        '--global-flag',
        '--agent-flag',
      ]));
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });
});
