import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';

import { runCLI } from '../helpers/run-cli.js';
import {
  createGatewayProject,
  fakeClaudeEnv,
} from '../gateway/helpers/fake-claude.js';

describe('gateway sessions command', () => {
  it('lists, shows, and searches persisted runtime sessions', async () => {
    const { projectRoot } = createGatewayProject({ prefix: 'testspec-gateway-sessions-' });
    const env = fakeClaudeEnv({
      lines: [
        { type: 'assistant_delta', agentName: 'spec-reviewer', delta: { text: 'login ' } },
        { type: 'assistant_delta', agentName: 'spec-reviewer', delta: { text: 'failure reviewed' } },
        { type: 'result', subtype: 'success' },
      ],
    });

    try {
      const run = await runCLI([
        'run',
        '--trust-project',
        '--session-id',
        'session-cli-history',
        'investigate login failure',
      ], {
        cwd: projectRoot,
        env,
        timeoutMs: 10000,
      });
      expect(run.exitCode).toBe(0);

      const list = await runCLI(['sessions', 'list'], {
        cwd: projectRoot,
        timeoutMs: 10000,
      });
      expect(list.exitCode).toBe(0);
      expect(list.stdout).toContain('session-cli-history');
      expect(list.stdout).toContain('completed');
      expect(list.stdout).toContain('login failure reviewed');

      const listJson = await runCLI(['sessions', 'list', '--json'], {
        cwd: projectRoot,
        timeoutMs: 10000,
      });
      expect(listJson.exitCode).toBe(0);
      const parsedList = JSON.parse(listJson.stdout) as Array<{ session: { id: string }; lastMessage?: { content: string } }>;
      expect(parsedList).toEqual([
        expect.objectContaining({
          session: expect.objectContaining({ id: 'session-cli-history' }),
          lastMessage: expect.objectContaining({ content: 'login failure reviewed' }),
        }),
      ]);

      const show = await runCLI(['sessions', 'show', 'session-cli-history'], {
        cwd: projectRoot,
        timeoutMs: 10000,
      });
      expect(show.exitCode).toBe(0);
      expect(show.stdout).toContain('Session: session-cli-history');
      expect(show.stdout).toContain('[user] investigate login failure');
      expect(show.stdout).toContain('[assistant] login failure reviewed');
      expect(show.stdout).toContain('[spec-reviewer] message');

      const showJson = await runCLI(['sessions', 'show', 'session-cli-history', '--json'], {
        cwd: projectRoot,
        timeoutMs: 10000,
      });
      expect(showJson.exitCode).toBe(0);
      const parsedShow = JSON.parse(showJson.stdout) as {
        session: { id: string };
        messages: Array<{ role: string; content: string }>;
      };
      expect(parsedShow.session.id).toBe('session-cli-history');
      expect(parsedShow.messages.map((message) => message.content)).toEqual([
        'investigate login failure',
        'login failure reviewed',
      ]);

      const search = await runCLI(['sessions', 'search', 'login', '--json'], {
        cwd: projectRoot,
        timeoutMs: 10000,
      });
      expect(search.exitCode).toBe(0);
      const parsedSearch = JSON.parse(search.stdout) as Array<{ session: { id: string } }>;
      expect(parsedSearch.map((entry) => entry.session.id)).toEqual(['session-cli-history']);
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('reports a missing session clearly', async () => {
    const { projectRoot } = createGatewayProject({ prefix: 'testspec-gateway-sessions-' });

    try {
      const result = await runCLI(['sessions', 'show', 'missing-session'], {
        cwd: projectRoot,
        timeoutMs: 10000,
      });

      expect(result.exitCode).toBe(1);
      expect(`${result.stdout}\n${result.stderr}`).toContain('Session not found: missing-session');
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });
});
