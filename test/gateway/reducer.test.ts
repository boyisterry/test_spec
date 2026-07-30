import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { rebuildAgentEventsForRun, StreamReducer } from '../../src/gateway/reducer/index.js';
import { GatewaySqliteStore } from '../../src/gateway/store/index.js';

function createStoreFixture(): { tempDir: string; store: GatewaySqliteStore; now: number } {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-reducer-'));
  const store = new GatewaySqliteStore(path.join(tempDir, 'gateway.db'));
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
  return { tempDir, store, now };
}

describe('StreamReducer', () => {
  it('rebuilds historical agent events without duplicating chat messages', () => {
    const { tempDir, store, now } = createStoreFixture();
    try {
      store.insertMessage({ sessionId: 'session-1', role: 'assistant', content: 'existing', createdAt: now });
      store.insertAgentEvent({
        runId: 'run-1', sessionId: 'session-1', agentName: 'testspec-master',
        eventKind: 'message', content: 'legacy attribution', createdAt: now,
      });
      const events = [{
        type: 'assistant',
        message: { content: [{
          type: 'tool_use', id: 'call-writer', name: 'Agent',
          input: { subagent_type: 'case-writer-agent', description: 'Write cases' },
        }] },
      }, {
        type: 'system', subtype: 'task_started', task_id: 'task-writer', tool_use_id: 'call-writer',
        subagent_type: 'case-writer-agent', description: 'Write cases',
      }, {
        type: 'assistant', subagent_type: 'case-writer-agent', parent_tool_use_id: 'call-writer',
        message: { content: [{ type: 'text', text: 'written' }] },
      }, {
        type: 'system', subtype: 'task_updated', task_id: 'task-writer', patch: { status: 'completed' },
      }];
      events.forEach((event, index) => store.insertRawEvent({
        runId: 'run-1', sessionId: 'session-1', eventType: event.type, eventData: event, createdAt: now + index,
      }));

      expect(rebuildAgentEventsForRun(store, 'run-1')).toEqual({
        runId: 'run-1', deletedEvents: 1, rebuiltEvents: 4,
      });
      expect(store.listMessages('session-1')).toHaveLength(1);
      expect(store.listAgentEvents('run-1')).toEqual(expect.arrayContaining([
        expect.objectContaining({ agentName: 'case-writer-agent', instanceId: 'call-writer', eventKind: 'started' }),
        expect.objectContaining({ agentName: 'case-writer-agent', instanceId: 'call-writer', eventKind: 'completed' }),
      ]));
    } finally {
      store.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('assembles assistant deltas and agent tool events', () => {
    const { tempDir, store, now } = createStoreFixture();

    try {
      const reducer = new StreamReducer({
        store,
        sessionId: 'session-1',
        runId: 'run-1',
        masterAgent: 'testspec-master',
      });
      reducer.handleEvent({ type: 'assistant_delta', delta: { text: 'hello ' } }, undefined, now);
      reducer.handleEvent({ type: 'assistant_delta', delta: { text: 'world' } }, undefined, now);
      reducer.handleEvent({ type: 'tool_use', agentName: 'spec-reviewer', name: 'Read' }, undefined, now);
      reducer.handleEvent({ type: 'result', subtype: 'success' }, undefined, now);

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
    } finally {
      store.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('does not duplicate assistant content when a complete message follows deltas', () => {
    const { tempDir, store, now } = createStoreFixture();

    try {
      const reducer = new StreamReducer({
        store,
        sessionId: 'session-1',
        runId: 'run-1',
        masterAgent: 'testspec-master',
      });

      reducer.handleEvent({ type: 'assistant_delta', agentName: 'spec-reviewer', delta: { text: 'hello ' } }, undefined, now);
      reducer.handleEvent({ type: 'assistant_delta', agentName: 'spec-reviewer', delta: { text: 'world' } }, undefined, now);
      reducer.handleEvent({ type: 'assistant', content: 'hello world' }, undefined, now);

      expect(store.listMessages('session-1')).toEqual([
        expect.objectContaining({
          role: 'assistant',
          content: 'hello world',
        }),
      ]);
      expect(store.listAgentEvents('run-1')).toEqual([
        expect.objectContaining({
          agentName: 'spec-reviewer',
          eventKind: 'message',
          content: 'hello world',
        }),
      ]);
    } finally {
      store.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('keeps interleaved assistant deltas isolated by agent instance', () => {
    const { tempDir, store, now } = createStoreFixture();

    try {
      const reducer = new StreamReducer({
        store,
        sessionId: 'session-1',
        runId: 'run-1',
        masterAgent: 'testspec-master',
      });

      reducer.handleEvent({
        type: 'assistant_delta',
        subagent_type: 'case-writer-agent',
        parent_tool_use_id: 'call-writer',
        delta: { text: 'writer ' },
      }, undefined, now);
      reducer.handleEvent({
        type: 'assistant_delta',
        subagent_type: 'case-review-agent',
        parent_tool_use_id: 'call-reviewer',
        delta: { text: 'reviewer ' },
      }, undefined, now + 1);
      reducer.handleEvent({
        type: 'assistant_delta',
        subagent_type: 'case-writer-agent',
        parent_tool_use_id: 'call-writer',
        delta: { text: 'done' },
      }, undefined, now + 2);
      reducer.flushAssistant(now + 3);

      expect(store.listMessages('session-1')).toEqual([
        expect.objectContaining({
          content: 'writer done',
          agentName: 'case-writer-agent',
          instanceId: 'call-writer',
        }),
        expect.objectContaining({
          content: 'reviewer ',
          agentName: 'case-review-agent',
          instanceId: 'call-reviewer',
        }),
      ]);
    } finally {
      store.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('skips the initial user echo when the prompt was already persisted', () => {
    const { tempDir, store, now } = createStoreFixture();

    try {
      store.insertMessage({
        sessionId: 'session-1',
        role: 'user',
        content: 'hello',
        createdAt: now,
      });
      const reducer = new StreamReducer({
        store,
        sessionId: 'session-1',
        runId: 'run-1',
        masterAgent: 'testspec-master',
        initialUserContent: 'hello',
      });

      reducer.handleEvent({ type: 'user', content: 'hello' }, undefined, now);

      expect(store.listMessages('session-1')).toEqual([
        expect.objectContaining({
          role: 'user',
          content: 'hello',
        }),
      ]);
    } finally {
      store.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('keeps Claude internal user events out of the chat transcript', () => {
    const { tempDir, store, now } = createStoreFixture();

    try {
      store.insertMessage({
        sessionId: 'session-1',
        role: 'user',
        content: 'hello',
        createdAt: now,
      });
      const reducer = new StreamReducer({
        store,
        sessionId: 'session-1',
        runId: 'run-1',
        masterAgent: 'testspec-master',
        initialUserContent: 'hello',
      });

      reducer.handleEvent({ type: 'user', content: 'hello' }, undefined, now);
      reducer.handleEvent({
        type: 'user',
        content: 'This Bash command contains multiple operations. The following part requires approval: curl http://localhost:8000/docs',
      }, undefined, now + 1);
      reducer.handleEvent({
        type: 'user',
        content: 'Permission to use Bash has been denied. IMPORTANT: You *may* attempt to accomplish this action using other tools.',
      }, undefined, now + 2);

      expect(store.listMessages('session-1')).toEqual([
        expect.objectContaining({
          role: 'user',
          content: 'hello',
        }),
      ]);
      expect(store.listAgentEvents('run-1')).toEqual(expect.arrayContaining([
        expect.objectContaining({
          agentName: 'testspec-master',
          eventKind: 'status',
          title: 'Command approval required',
        }),
        expect.objectContaining({
          agentName: 'testspec-master',
          eventKind: 'status',
          title: 'Permission feedback',
        }),
      ]));
    } finally {
      store.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('projects Claude native sub-agent events into agent events', () => {
    const { tempDir, store, now } = createStoreFixture();

    try {
      const reducer = new StreamReducer({
        store,
        sessionId: 'session-1',
        runId: 'run-1',
        masterAgent: 'testspec-leader',
      });

      reducer.handleEvent({
        type: 'assistant',
        message: {
          content: [{
            type: 'tool_use',
            id: 'call-agent',
            name: 'Agent',
            input: {
              description: 'Generate cases',
              subagent_type: 'case-writer-agent',
              prompt: 'write cases',
            },
          }],
        },
      }, undefined, now);
      reducer.handleEvent({
        type: 'system',
        subtype: 'task_started',
        task_id: 'task-agent',
        tool_use_id: 'call-agent',
        description: 'Generate cases',
        subagent_type: 'case-writer-agent',
      }, undefined, now + 1);
      reducer.handleEvent({
        type: 'assistant',
        subagent_type: 'case-writer-agent',
        parent_tool_use_id: 'call-agent',
        message: {
          content: [{
            type: 'tool_use',
            id: 'call-read',
            name: 'Read',
            input: { file_path: 'analysis.md' },
          }],
        },
      }, undefined, now + 2);
      reducer.handleEvent({
        type: 'user',
        subagent_type: 'case-writer-agent',
        parent_tool_use_id: 'call-agent',
        message: {
          content: [{
            type: 'tool_result',
            tool_use_id: 'call-read',
            content: 'analysis content',
          }],
        },
      }, undefined, now + 3);
      reducer.handleEvent({
        type: 'assistant',
        subagent_type: 'case-writer-agent',
        parent_tool_use_id: 'call-agent',
        message: {
          content: [{ type: 'text', text: 'cases completed' }],
        },
      }, undefined, now + 4);
      reducer.handleEvent({
        type: 'system',
        subtype: 'task_updated',
        task_id: 'task-agent',
        patch: { status: 'completed' },
      }, undefined, now + 5);

      expect(store.listAgentEvents('run-1')).toEqual(expect.arrayContaining([
        expect.objectContaining({
          agentName: 'case-writer-agent',
          parentAgentName: 'testspec-leader',
          eventKind: 'started',
          title: 'Generate cases',
          instanceId: 'call-agent',
        }),
        expect.objectContaining({
          agentName: 'case-writer-agent',
          parentAgentName: 'testspec-leader',
          eventKind: 'tool_call',
          title: 'Read',
        }),
        expect.objectContaining({
          agentName: 'case-writer-agent',
          parentAgentName: 'testspec-leader',
          eventKind: 'tool_result',
          content: 'analysis content',
        }),
        expect.objectContaining({
          agentName: 'case-writer-agent',
          parentAgentName: 'testspec-leader',
          eventKind: 'message',
          content: 'cases completed',
          instanceId: 'call-agent',
        }),
        expect.objectContaining({
          agentName: 'case-writer-agent',
          eventKind: 'completed',
          status: 'completed',
          instanceId: 'call-agent',
        }),
      ]));
    } finally {
      store.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
