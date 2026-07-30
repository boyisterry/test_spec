import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { buildClaudeArgs, ClaudeCliRunner } from '../../src/gateway/runner/index.js';
import { createRunFilePaths } from '../../src/gateway/runtime/index.js';
import { GatewaySqliteStore } from '../../src/gateway/store/index.js';

describe('ClaudeCliRunner', () => {
  it('builds file-based Claude args', () => {
    const args = buildClaudeArgs({
      executable: 'claude',
      sessionId: 'session-1',
      runId: 'run-1',
      agent: 'testspec-master',
      cwd: '/repo',
      prompt: 'hello',
      addDirs: ['/repo'],
      runtimeDir: '/runtime',
      systemPromptFile: '/runtime/prompts/system.md',
      appendSystemPromptFile: '/runtime/prompts/append.md',
      permissionMode: 'acceptEdits',
      jsonSchema: { type: 'object', required: ['status'] },
      store: {} as never,
      runFiles: {} as never,
    });

    expect(args).toContain('--include-partial-messages');
    expect(args).toContain('--system-prompt-file');
    expect(args).toContain('--append-system-prompt-file');
    expect(args).toContain('--json-schema');
    expect(args).not.toContain('--agents');
    expect(args.at(-1)).toBe('hello');
  });

  it('uses Claude resume mode for later turns in an existing session', () => {
    const args = buildClaudeArgs({
      executable: 'claude',
      sessionId: '11111111-1111-4111-8111-111111111111',
      resumeSession: true,
      runId: 'run-2',
      agent: 'testspec-master',
      cwd: '/repo',
      prompt: 'continue',
      addDirs: ['/repo'],
      permissionMode: 'acceptEdits',
      store: {} as never,
      runFiles: {} as never,
    });

    expect(args).toContain('--resume');
    expect(args).toContain('11111111-1111-4111-8111-111111111111');
    expect(args).not.toContain('--session-id');
    expect(args.at(-1)).toBe('continue');
  });

  it('runs a fake Claude CLI and persists stream projections', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-runner-'));
    const fakeClaude = path.join(tempDir, 'fake-claude.mjs');
    fs.writeFileSync(
      fakeClaude,
      `#!/usr/bin/env node
console.log(JSON.stringify({ type: 'assistant_delta', delta: { text: 'hello ' } }));
console.log(JSON.stringify({ type: 'assistant_delta', delta: { text: 'world' } }));
console.log(JSON.stringify({ type: 'tool_use', agentName: 'spec-reviewer', name: 'Read' }));
console.log(JSON.stringify({ type: 'result', subtype: 'success' }));
console.error('stderr line');
`
    );
    fs.chmodSync(fakeClaude, 0o755);

    const store = new GatewaySqliteStore(path.join(tempDir, 'gateway.db'));
    try {
      const now = Date.now();
      store.createSession({
        id: 'session-1',
        agent: 'testspec-master',
        status: 'running',
        createdAt: now,
        updatedAt: now,
      });
      store.createRun({
        id: 'run-1',
        sessionId: 'session-1',
        agent: 'testspec-master',
        status: 'queued',
        cwd: tempDir,
        prompt: 'hello',
        createdAt: now,
      });

      const runFiles = await createRunFilePaths(path.join(tempDir, 'runs'), 'run-1');
      const runner = new ClaudeCliRunner();
      const result = await runner.run({
        executable: fakeClaude,
        sessionId: 'session-1',
        runId: 'run-1',
        agent: 'testspec-master',
        cwd: tempDir,
        prompt: 'hello',
        addDirs: [tempDir],
        outputFormat: 'stream-json',
        store,
        runFiles,
      });

      expect(result.exitCode).toBe(0);
      expect(store.getRun('run-1')?.status).toBe('completed');
      expect(store.listMessages('session-1')).toEqual([
        expect.objectContaining({
          role: 'assistant',
          content: 'hello world',
        }),
      ]);
      expect(store.listAgentEvents('run-1')).toEqual([
        expect.objectContaining({
          agentName: 'spec-reviewer',
          eventKind: 'tool_call',
          title: 'Read',
        }),
        expect.objectContaining({
          eventKind: 'message',
          content: 'hello world',
        }),
        expect.objectContaining({
          eventKind: 'completed',
        }),
      ]);
      expect(fs.readFileSync(runFiles.eventsPath, 'utf-8')).toContain('assistant_delta');
      expect(fs.readFileSync(runFiles.stderrPath, 'utf-8')).toContain('stderr line');
    } finally {
      store.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('surfaces a clear compatibility error when Claude cannot discover a generated agent definition', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-runner-'));
    const fakeClaude = path.join(tempDir, 'incompatible-claude.mjs');
    fs.writeFileSync(
      fakeClaude,
      `#!/usr/bin/env node
console.error('Agent testspec-master not found in runtime .claude directories');
process.exit(1);
`
    );
    fs.chmodSync(fakeClaude, 0o755);

    const store = new GatewaySqliteStore(path.join(tempDir, 'gateway.db'));
    try {
      const now = Date.now();
      store.createSession({
        id: 'session-add-dir',
        agent: 'testspec-master',
        status: 'running',
        createdAt: now,
        updatedAt: now,
      });
      store.createRun({
        id: 'run-add-dir',
        sessionId: 'session-add-dir',
        agent: 'testspec-master',
        status: 'queued',
        cwd: tempDir,
        prompt: 'hello',
        createdAt: now,
      });

      const runFiles = await createRunFilePaths(path.join(tempDir, 'runs'), 'run-add-dir');
      const runner = new ClaudeCliRunner();
      const result = await runner.run({
        executable: fakeClaude,
        sessionId: 'session-add-dir',
        runId: 'run-add-dir',
        agent: 'testspec-master',
        cwd: tempDir,
        prompt: 'hello',
        addDirs: [tempDir],
        runtimeDir: path.join(tempDir, 'runtime'),
        outputFormat: 'stream-json',
        store,
        runFiles,
      });

      expect(result.status).toBe('failed');
      expect(result.error).toContain('could not discover the generated TestSpec agent definition');
      expect(store.getRun('run-add-dir')?.error).toContain('could not discover the generated TestSpec agent definition');
      expect(fs.readFileSync(runFiles.stderrPath, 'utf-8')).toContain('Agent testspec-master not found');
    } finally {
      store.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('closes active sub-agent instances when the Claude process fails', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-runner-'));
    const fakeClaude = path.join(tempDir, 'failed-subagent-claude.mjs');
    fs.writeFileSync(
      fakeClaude,
      `#!/usr/bin/env node
console.log(JSON.stringify({
  type: 'assistant',
  message: { content: [{
    type: 'tool_use', id: 'call-reviewer', name: 'Agent',
    input: { subagent_type: 'case-review-agent', description: 'Review cases' }
  }] }
}));
console.log(JSON.stringify({
  type: 'system', subtype: 'task_started', task_id: 'task-reviewer',
  tool_use_id: 'call-reviewer', subagent_type: 'case-review-agent'
}));
process.exit(1);
`
    );
    fs.chmodSync(fakeClaude, 0o755);

    const store = new GatewaySqliteStore(path.join(tempDir, 'gateway.db'));
    try {
      const now = Date.now();
      store.createSession({
        id: 'session-failed-agent', agent: 'testspec-master', status: 'running',
        createdAt: now, updatedAt: now,
      });
      store.createRun({
        id: 'run-failed-agent', sessionId: 'session-failed-agent', agent: 'testspec-master',
        status: 'queued', cwd: tempDir, prompt: 'review', createdAt: now,
      });
      const runFiles = await createRunFilePaths(path.join(tempDir, 'runs'), 'run-failed-agent');
      const result = await new ClaudeCliRunner().run({
        executable: fakeClaude,
        sessionId: 'session-failed-agent',
        runId: 'run-failed-agent',
        agent: 'testspec-master',
        cwd: tempDir,
        prompt: 'review',
        addDirs: [tempDir],
        outputFormat: 'stream-json',
        store,
        runFiles,
      });

      expect(result.status).toBe('failed');
      expect(store.listAgentEvents('run-failed-agent')).toEqual(expect.arrayContaining([
        expect.objectContaining({
          agentName: 'case-review-agent',
          instanceId: 'call-reviewer',
          eventKind: 'failed',
          status: 'failed',
        }),
      ]));
    } finally {
      store.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('marks cancelled runs as cancelled instead of failed', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-runner-'));
    const fakeClaude = path.join(tempDir, 'slow-claude.mjs');
    fs.writeFileSync(
      fakeClaude,
      `#!/usr/bin/env node
setInterval(() => {}, 1000);
`
    );
    fs.chmodSync(fakeClaude, 0o755);

    const store = new GatewaySqliteStore(path.join(tempDir, 'gateway.db'));
    try {
      const now = Date.now();
      store.createSession({
        id: 'session-cancel',
        agent: 'testspec-master',
        status: 'running',
        createdAt: now,
        updatedAt: now,
      });
      store.createRun({
        id: 'run-cancel',
        sessionId: 'session-cancel',
        agent: 'testspec-master',
        status: 'queued',
        cwd: tempDir,
        prompt: 'cancel me',
        createdAt: now,
      });

      const runFiles = await createRunFilePaths(path.join(tempDir, 'runs'), 'run-cancel');
      const runner = new ClaudeCliRunner();
      const runPromise = runner.run({
        executable: fakeClaude,
        sessionId: 'session-cancel',
        runId: 'run-cancel',
        agent: 'testspec-master',
        cwd: tempDir,
        prompt: 'cancel me',
        addDirs: [tempDir],
        outputFormat: 'stream-json',
        store,
        runFiles,
      });

      await new Promise<void>((resolve, reject) => {
        const startedAt = Date.now();
        const timer = setInterval(() => {
          if (store.getRun('run-cancel')?.processId !== undefined) {
            clearInterval(timer);
            resolve();
          } else if (Date.now() - startedAt > 3000) {
            clearInterval(timer);
            reject(new Error('Timed out waiting for fake Claude process to start'));
          }
        }, 25);
      });

      expect(await runner.cancel('run-cancel')).toBe(true);
      const result = await runPromise;

      expect(result.status).toBe('cancelled');
      expect(store.getRun('run-cancel')?.status).toBe('cancelled');
      expect(store.getRun('run-cancel')?.error).toBeUndefined();
    } finally {
      store.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
