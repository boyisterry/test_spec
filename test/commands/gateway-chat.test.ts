import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';

import { runCLI } from '../helpers/run-cli.js';
import {
  createGatewayProject,
  fakeClaudeEnv,
} from '../gateway/helpers/fake-claude.js';

describe('gateway chat command', () => {
  it('supports interactive control commands over the runtime service', async () => {
    const { projectRoot } = createGatewayProject({ prefix: 'testspec-gateway-chat-' });

    try {
      const result = await runCLI(['chat', '--trust-project'], {
        cwd: projectRoot,
        input: '/config\n/records\n/agents\n/new\n/exit\n',
        timeoutMs: 10000,
      });

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('Controls: /agents /records /config /cancel /new /exit');
      expect(result.stdout).toContain('"masterAgent": "testspec-master"');
      expect(result.stdout).toContain('No active session.');
      expect(result.stdout).toContain('Started a new session.');
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('cancels an active chat run and keeps persisted records queryable', async () => {
    const { projectRoot } = createGatewayProject({ prefix: 'testspec-gateway-chat-' });

    try {
      const result = await runCLI(['chat', '--trust-project'], {
        cwd: projectRoot,
        input: 'long task\n/cancel\n/records\n/agents\n/exit\n',
        env: fakeClaudeEnv({
          startDelayMs: 250,
          neverExit: true,
        }),
        timeoutMs: 10000,
      });

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('Run cancelled:');
      expect(result.stdout).toContain('Messages:');
      expect(result.stdout).toContain('[user] long task');
      expect(result.stdout).toContain('Runs:');
      expect(result.stdout).toContain('cancelled');
      expect(result.stdout).toContain('Agent Events:');
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });
});
