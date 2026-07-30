import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { GatewaySqliteStore } from '../../src/gateway/store/index.js';

describe('GatewaySqliteStore', () => {
  it('stores sessions, runs, messages, raw events, agent events, and search results', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-store-'));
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
      store.markRunStarted('run-1', 123, now + 1);
      store.insertMessage({
        sessionId: 'session-1',
        runId: 'run-1',
        role: 'user',
        content: '登录失败',
        agentName: 'testspec-master',
        createdAt: now,
      });
      const rawEventId = store.insertRawEvent({
        sessionId: 'session-1',
        runId: 'run-1',
        eventType: 'tool_use',
        eventData: { type: 'tool_use', name: 'Read' },
        createdAt: now,
      });
      store.insertAgentEvent({
        runId: 'run-1',
        sessionId: 'session-1',
        agentName: 'spec-reviewer',
        parentAgentName: 'testspec-master',
        instanceId: 'call-reviewer-1',
        eventKind: 'tool_call',
        title: 'Read',
        rawEventId,
        createdAt: now,
      });
      store.upsertFileChange({
        runId: 'run-1',
        sessionId: 'session-1',
        path: 'generated.md',
        absolutePath: path.join(tempDir, 'generated.md'),
        changeKind: 'created',
        size: 12,
        additions: 1,
        deletions: 0,
        isBinary: false,
        createdAt: now,
        updatedAt: now,
      });
      store.upsertFileChange({
        runId: 'run-1',
        sessionId: 'session-1',
        path: 'generated.md',
        absolutePath: path.join(tempDir, 'generated.md'),
        changeKind: 'modified',
        size: 24,
        additions: 2,
        deletions: 1,
        isBinary: false,
        createdAt: now,
        updatedAt: now + 1,
      });
      store.markRunFinished('run-1', 'completed', undefined, now + 2);
      store.updateSessionStatus('session-1', 'completed', now + 2);

      expect(store.getRun('run-1')?.status).toBe('completed');
      expect(store.getRun('run-1')?.processId).toBe(123);
      expect(store.getSession('session-1')?.status).toBe('completed');
      expect(store.updateSessionTitle('session-1', 'Login failure review', now + 3)).toEqual(expect.objectContaining({
        id: 'session-1',
        metadata: expect.objectContaining({ title: 'Login failure review' }),
      }));
      expect(store.listSessions()).toEqual([
        expect.objectContaining({
          id: 'session-1',
          metadata: expect.objectContaining({ title: 'Login failure review' }),
        }),
      ]);
      expect(store.listRuns('session-1')).toEqual([
        expect.objectContaining({ id: 'run-1' }),
      ]);
      expect(store.listMessages('session-1')).toEqual([
        expect.objectContaining({
          runId: 'run-1',
          agentName: 'testspec-master',
          role: 'user',
        }),
      ]);
      expect(store.listRawEvents({ runId: 'run-1' })).toEqual([
        expect.objectContaining({
          eventType: 'tool_use',
          eventData: { type: 'tool_use', name: 'Read' },
        }),
      ]);
      expect(store.listAgentEvents('run-1')).toEqual([
        expect.objectContaining({
          agentName: 'spec-reviewer',
          eventKind: 'tool_call',
          title: 'Read',
          instanceId: 'call-reviewer-1',
        }),
      ]);
      expect(store.listFileChanges('run-1')).toEqual([
        expect.objectContaining({
          path: 'generated.md',
          changeKind: 'modified',
          additions: 2,
          deletions: 1,
        }),
      ]);
      expect(store.searchSessions('登录')).toEqual([
        expect.objectContaining({ id: 'session-1' }),
      ]);
      expect(store.deleteSession('session-1')).toBe(true);
      expect(store.getSession('session-1')).toBeNull();
      expect(store.getRun('run-1')).toBeNull();
      expect(store.listMessages('session-1')).toHaveLength(0);
      expect(store.listRawEvents({ runId: 'run-1' })).toHaveLength(0);
      expect(store.listAgentEvents('run-1')).toHaveLength(0);
      expect(store.listFileChanges('run-1')).toHaveLength(0);
      expect(store.deleteSession('session-1')).toBe(false);
      store.close();
      expect(() => store.close()).not.toThrow();
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
