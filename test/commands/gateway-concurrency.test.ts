import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

import { runCLI } from '../helpers/run-cli.js';
import {
  createGatewayProject,
  fakeClaudeEnv,
  waitForFile,
} from '../gateway/helpers/fake-claude.js';

describe('gateway CLI concurrency', () => {
  it('rejects same-session runs across separate CLI processes', async () => {
    const { projectRoot } = createGatewayProject({ prefix: 'testspec-gateway-cli-concurrency-' });
    const startedFile = path.join(projectRoot, '.testspec', 'fake-claude-started');

    try {
      const first = runCLI(['run', '--trust-project', '--session-id', 'same-session', 'first'], {
        cwd: projectRoot,
        timeoutMs: 7000,
        env: fakeClaudeEnv({
          startedFile,
          startDelayMs: 1500,
          lines: [
            { type: 'assistant_delta', delta: { text: 'first done' } },
            { type: 'result', subtype: 'success' },
          ],
        }),
      });

      await waitForFile(startedFile);

      const second = await runCLI(['run', '--trust-project', '--session-id', 'same-session', 'second'], {
        cwd: projectRoot,
        timeoutMs: 5000,
        env: fakeClaudeEnv({
          lines: [
            { type: 'assistant_delta', delta: { text: 'should not run' } },
            { type: 'result', subtype: 'success' },
          ],
        }),
      });

      expect(second.exitCode).not.toBe(0);
      expect(`${second.stdout}\n${second.stderr}`).toMatch(/already active for session same-session/);

      const firstResult = await first;
      expect(firstResult.exitCode).toBe(0);
      expect(firstResult.timedOut).toBe(false);
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });
});
