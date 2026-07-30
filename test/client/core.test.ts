import { describe, expect, it, vi } from 'vitest';

import { BrowserRpcRuntimeClient } from '../../src/client/core/browser-rpc-client.js';
import { formatRuntimeStreamEvent, getAgentViews, TestSpecClientState } from '../../src/client/core/index.js';
import { renderCliRuntimeEvent } from '../../src/client/cli/index.js';
import type { RuntimeEvent } from '../../src/gateway/service/index.js';
import type { ResolvedGatewayConfig } from '../../src/gateway/config/index.js';

describe('client core state and formatting', () => {
  it('normalizes stream events for shared CLI/browser rendering', () => {
    const delta: RuntimeEvent = {
      type: 'stream.event',
      runId: 'run-1',
      sessionId: 'session-1',
      event: {
        rawEventId: 1,
        eventType: 'assistant_delta',
        eventData: { type: 'assistant_delta', delta: { text: 'hello' } },
        createdAt: 100,
      },
      createdAt: 100,
    };
    expect(formatRuntimeStreamEvent(delta)).toBe('hello');

    const message: RuntimeEvent = {
      type: 'stream.event',
      runId: 'run-1',
      sessionId: 'session-1',
      event: {
        rawEventId: 4,
        eventType: 'assistant',
        eventData: { type: 'assistant', message: { content: 'complete answer' } },
        createdAt: 102,
      },
      createdAt: 102,
    };
    expect(formatRuntimeStreamEvent(message)).toBe('complete answer');

    const tool: RuntimeEvent = {
      type: 'stream.event',
      runId: 'run-1',
      sessionId: 'session-1',
      event: {
        rawEventId: 2,
        eventType: 'tool_use',
        eventData: { type: 'tool_use', name: 'Read' },
        createdAt: 101,
      },
      createdAt: 101,
    };
    expect(formatRuntimeStreamEvent(tool)).toBe('\n[tool] Read\n');

    const mixed: RuntimeEvent = {
      type: 'stream.event',
      runId: 'run-1',
      sessionId: 'session-1',
      agent: 'testspec-leader',
      event: {
        rawEventId: 3,
        eventType: 'assistant',
        eventData: {
          type: 'assistant',
          message: { content: [
            { type: 'text', text: 'I will delegate.' },
            {
              type: 'tool_use',
              id: 'call-reviewer',
              name: 'Agent',
              input: { subagent_type: 'case-review-agent' },
            },
          ] },
        },
        createdAt: 101,
      },
      createdAt: 101,
    };
    expect(formatRuntimeStreamEvent(mixed)).toBe('I will delegate.\n[tool] case-review-agent\n');

    const state = new TestSpecClientState();
    state.applyRuntimeEvent(mixed);
    expect(state.timelineByRun.get('run-1')).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'assistant_message', agentName: 'testspec-leader' }),
      expect.objectContaining({ kind: 'tool_call', agentName: 'case-review-agent', instanceId: 'call-reviewer' }),
    ]));
  });

  it('renders CLI assistant messages without duplicating streamed deltas', () => {
    const chunks: string[] = [];
    const write = (chunk: string): void => {
      chunks.push(chunk);
    };

    renderCliRuntimeEvent({
      type: 'stream.event',
      runId: 'run-cli-delta',
      sessionId: 'session-cli',
      event: {
        rawEventId: 1,
        eventType: 'assistant_delta',
        eventData: { type: 'assistant_delta', delta: { text: 'hello ' } },
        createdAt: 100,
      },
      createdAt: 100,
    }, { write });
    renderCliRuntimeEvent({
      type: 'stream.event',
      runId: 'run-cli-delta',
      sessionId: 'session-cli',
      event: {
        rawEventId: 2,
        eventType: 'assistant',
        eventData: { type: 'assistant', message: { content: 'hello world' } },
        createdAt: 101,
      },
      createdAt: 101,
    }, { write });

    expect(chunks.join('')).toBe('hello world');

    const fullOnly: string[] = [];
    renderCliRuntimeEvent({
      type: 'stream.event',
      runId: 'run-cli-full',
      sessionId: 'session-cli',
      event: {
        rawEventId: 3,
        eventType: 'assistant',
        eventData: { type: 'assistant', message: { content: 'full only' } },
        createdAt: 102,
      },
      createdAt: 102,
    }, { write: (chunk) => fullOnly.push(chunk) });

    expect(fullOnly.join('')).toBe('full only');
  });

  it('prints all runtime events as JSON lines for machine-readable CLI mode', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    renderCliRuntimeEvent({
      type: 'run.queued',
      runId: 'run-json',
      sessionId: 'session-json',
      agent: 'testspec-master',
      status: 'queued',
      createdAt: 100,
    }, { json: true });
    renderCliRuntimeEvent({
      type: 'stream.event',
      runId: 'run-json',
      sessionId: 'session-json',
      event: {
        rawEventId: 1,
        eventType: 'assistant',
        eventData: { type: 'assistant', message: { content: 'done' } },
        createdAt: 101,
      },
      createdAt: 101,
    }, { json: true });

    expect(log).toHaveBeenCalledTimes(2);
    expect(JSON.parse(log.mock.calls[0][0] as string)).toEqual(expect.objectContaining({
      type: 'run.queued',
      runId: 'run-json',
    }));
    expect(JSON.parse(log.mock.calls[1][0] as string)).toEqual(expect.objectContaining({
      type: 'stream.event',
      runId: 'run-json',
    }));
    log.mockRestore();
  });

  it('applies runtime events into a reusable client state model', () => {
    const state = new TestSpecClientState();

    state.applyRuntimeEvent({
      type: 'run.queued',
      runId: 'run-1',
      sessionId: 'session-1',
      agent: 'testspec-master',
      status: 'queued',
      createdAt: 100,
    });
    expect(state.activeRunId).toBe('run-1');
    expect(state.activeSessionId).toBe('session-1');
    expect(state.runs.get('run-1')).toEqual(expect.objectContaining({
      status: 'queued',
      agent: 'testspec-master',
    }));

    state.applyRuntimeEvent({
      type: 'run.running',
      runId: 'run-1',
      sessionId: 'session-1',
      agent: 'testspec-master',
      status: 'running',
      createdAt: 101,
    });
    expect(state.activeRunId).toBe('run-1');
    expect(state.runs.get('run-1')).toEqual(expect.objectContaining({
      status: 'running',
      startedAt: 101,
    }));

    state.applyRuntimeEvent({
      type: 'stream.event',
      runId: 'run-1',
      sessionId: 'session-1',
      event: {
        rawEventId: 3,
        eventType: 'assistant_delta',
        eventData: { type: 'assistant_delta', delta: { text: 'partial' } },
        createdAt: 102,
      },
      createdAt: 102,
    });
    expect(state.streamingTextByRun.get('run-1')).toBe('partial');
    expect(state.timelineByRun.get('run-1')?.some((item) => item.kind === 'assistant_delta')).toBe(false);

    state.applyRuntimeEvent({
      type: 'run.completed',
      runId: 'run-1',
      sessionId: 'session-1',
      agent: 'testspec-master',
      status: 'completed',
      createdAt: 103,
    });
    expect(state.activeRunId).toBeUndefined();
    expect(state.runs.get('run-1')).toEqual(expect.objectContaining({
      status: 'completed',
      startedAt: 101,
      finishedAt: 103,
    }));

    state.applyRuntimeEvent({
      type: 'run.queued',
      runId: 'run-conflict',
      sessionId: 'session-1',
      agent: 'testspec-master',
      status: 'queued',
      createdAt: 103,
    });
    state.applyRuntimeEvent({
      type: 'run.conflict',
      runId: 'run-conflict',
      sessionId: 'session-1',
      agent: 'testspec-master',
      status: 'failed',
      error: 'A run is already active for session session-1',
      code: 'session_conflict',
      createdAt: 104,
    });
    expect(state.activeRunId).toBeUndefined();
    expect(state.runs.get('run-conflict')).toEqual(expect.objectContaining({
      status: 'failed',
      error: 'A run is already active for session session-1',
      finishedAt: 104,
    }));
  });

  it('tracks run inspector timeline, file changes, and grouped sub-agent instances', () => {
    const state = new TestSpecClientState();
    state.applyRuntimeEvent({
      type: 'run.queued',
      runId: 'run-inspector',
      sessionId: 'session-inspector',
      agent: 'testspec-master',
      status: 'queued',
      createdAt: 100,
    });
    state.applyRuntimeEvent({
      type: 'stream.event',
      runId: 'run-inspector',
      sessionId: 'session-inspector',
      agent: 'testspec-master',
      event: {
        rawEventId: 9,
        eventType: 'tool_use',
        eventData: { type: 'tool_use', name: 'Write', agentName: 'case-writer-agent', parentAgentName: 'testspec-master' },
        createdAt: 101,
      },
      createdAt: 101,
    });
    state.applyRuntimeEvent({
      type: 'stream.event',
      runId: 'run-inspector',
      sessionId: 'session-inspector',
      agent: 'testspec-master',
      event: {
        rawEventId: 10,
        eventType: 'assistant_delta',
        eventData: { type: 'assistant_delta', delta: { text: 'streaming token' } },
        createdAt: 102,
      },
      createdAt: 102,
    });
    state.applyRuntimeEvent({
      type: 'run.file_changes',
      runId: 'run-inspector',
      sessionId: 'session-inspector',
      agent: 'testspec-master',
      fileChanges: [{
        runId: 'run-inspector',
        sessionId: 'session-inspector',
        path: 'cases/login.md',
        absolutePath: '/tmp/project/cases/login.md',
        changeKind: 'created',
        additions: 4,
        deletions: 0,
        isBinary: false,
        createdAt: 102,
        updatedAt: 102,
      }],
      createdAt: 102,
    });

    expect(state.timelineByRun.get('run-inspector')).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'queued', agentName: 'testspec-master' }),
      expect.objectContaining({ kind: 'tool_call', title: 'Tool: Write', agentName: 'case-writer-agent' }),
    ]));
    expect(state.timelineByRun.get('run-inspector')?.some((item) => item.kind === 'assistant_delta')).toBe(false);

    state.setRawEvents([{
      id: 11,
      sessionId: 'session-inspector',
      runId: 'run-inspector',
      eventType: 'system',
      eventData: {
        type: 'system',
        subtype: 'task_started',
        description: 'Generate cases',
        subagent_type: 'case-writer-agent',
      },
      createdAt: 103,
    }, {
      id: 12,
      sessionId: 'session-inspector',
      runId: 'run-inspector',
      eventType: 'assistant',
      eventData: {
        type: 'assistant',
        message: {
          content: [{
            type: 'tool_use',
            id: 'call-review-agent',
            name: 'Agent',
            input: {
              description: 'Review cases',
              subagent_type: 'case-review-agent',
            },
          }],
        },
      },
      createdAt: 104,
    }], { agent: 'testspec-master' });
    expect(state.timelineByRun.get('run-inspector')).toEqual(expect.arrayContaining([
      expect.objectContaining({ agentName: 'case-writer-agent', parentAgentName: 'testspec-master', title: 'Sub-agent started: Generate cases' }),
      expect.objectContaining({ agentName: 'case-review-agent', parentAgentName: 'testspec-master', title: 'Sub-agent: case-review-agent' }),
    ]));
    expect(state.agentSummariesByRun.get('run-inspector')).toEqual(expect.arrayContaining([
      expect.objectContaining({ agentName: 'case-writer-agent' }),
      expect.objectContaining({ agentName: 'case-review-agent' }),
    ]));

    state.setRuns([{
      id: 'run-inspector',
      sessionId: 'session-inspector',
      agent: 'testspec-master',
      status: 'completed',
      cwd: '/tmp/project',
      prompt: 'inspect',
      createdAt: 100,
      finishedAt: 110,
    }]);
    state.setAgentEvents('run-inspector', [{
      id: 12,
      runId: 'run-inspector',
      sessionId: 'session-inspector',
      agentName: 'case-review-agent',
      parentAgentName: 'testspec-master',
      instanceId: 'call-review-1',
      eventKind: 'completed',
      title: 'Review completed',
      status: 'completed',
      createdAt: 108,
    }, {
      id: 13,
      runId: 'run-inspector',
      sessionId: 'session-inspector',
      agentName: 'case-review-agent',
      parentAgentName: 'testspec-master',
      instanceId: 'call-review-2',
      eventKind: 'tool_call',
      title: 'Second review instance',
      createdAt: 109,
    }, {
      id: 14,
      runId: 'run-inspector',
      sessionId: 'session-inspector',
      agentName: 'case-writer-agent',
      parentAgentName: 'testspec-master',
      instanceId: 'call-writer-1',
      eventKind: 'message',
      title: 'Write finished',
      createdAt: 110,
    }]);
    expect(state.timelineByRun.get('run-inspector')).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'queued', title: 'Run queued' }),
      expect.objectContaining({ kind: 'completed', title: 'Review completed', agentName: 'case-review-agent' }),
      expect.objectContaining({ kind: 'tool_call', title: 'Second review instance', agentName: 'case-review-agent' }),
      expect.objectContaining({ kind: 'message', title: 'Write finished', agentName: 'case-writer-agent' }),
      expect.objectContaining({ kind: 'completed', title: 'Run completed' }),
    ]));
    expect(state.agentSummariesByRun.get('run-inspector')).toEqual(expect.arrayContaining([
      expect.objectContaining({
        agentName: 'case-review-agent',
        eventCount: 2,
        status: 'running',
        activeInstanceCount: 1,
        instances: expect.arrayContaining([
          expect.objectContaining({ instanceId: 'call-review-1', status: 'completed' }),
          expect.objectContaining({ instanceId: 'call-review-2', status: 'running' }),
        ]),
      }),
      expect.objectContaining({
        agentName: 'case-writer-agent',
        eventCount: 1,
        instances: expect.arrayContaining([
          expect.objectContaining({ instanceId: 'call-writer-1', status: 'running' }),
        ]),
      }),
    ]));
    const summariesBeforeRawReload = state.agentSummariesByRun.get('run-inspector');
    state.setRawEvents([{
      id: 99,
      sessionId: 'session-inspector',
      runId: 'run-inspector',
      eventType: 'result',
      eventData: { type: 'result', subtype: 'success' },
      createdAt: 120,
    }], { agent: 'testspec-master' });
    expect(state.agentSummariesByRun.get('run-inspector')).toEqual(summariesBeforeRawReload);
    expect(state.fileChangesByRun.get('run-inspector')).toEqual([
      expect.objectContaining({ path: 'cases/login.md', changeKind: 'created' }),
    ]);
    expect(state.recentEventsByRun.get('run-inspector')).toHaveLength(2);
  });

  it('tracks a live sub-agent instance from dispatch through completion', () => {
    const state = new TestSpecClientState();
    const base = {
      runId: 'run-live-agent',
      sessionId: 'session-live-agent',
      agent: 'testspec-leader',
    };
    state.applyRuntimeEvent({
      type: 'run.queued',
      ...base,
      status: 'queued',
      createdAt: 100,
    });
    state.applyRuntimeEvent({
      type: 'stream.event',
      ...base,
      event: {
        rawEventId: 1,
        eventType: 'assistant',
        eventData: {
          type: 'assistant',
          message: { content: [{
            type: 'tool_use',
            id: 'call-case-writer',
            name: 'Agent',
            input: { subagent_type: 'case-writer-agent', description: 'Write cases' },
          }] },
        },
        createdAt: 101,
      },
      createdAt: 101,
    });
    state.applyRuntimeEvent({
      type: 'stream.event',
      ...base,
      event: {
        rawEventId: 2,
        eventType: 'system',
        eventData: {
          type: 'system',
          subtype: 'task_started',
          task_id: 'task-case-writer',
          tool_use_id: 'call-case-writer',
          subagent_type: 'case-writer-agent',
          description: 'Write cases',
        },
        createdAt: 102,
      },
      createdAt: 102,
    });

    expect(state.agentSummariesByRun.get(base.runId)).toEqual([
      expect.objectContaining({
        agentName: 'case-writer-agent',
        status: 'running',
        activeInstanceCount: 1,
        instances: [expect.objectContaining({ instanceId: 'call-case-writer', status: 'running' })],
      }),
    ]);

    state.applyRuntimeEvent({
      type: 'stream.event',
      ...base,
      event: {
        rawEventId: 3,
        eventType: 'system',
        eventData: {
          type: 'system',
          subtype: 'task_updated',
          task_id: 'task-case-writer',
          patch: { status: 'completed' },
        },
        createdAt: 103,
      },
      createdAt: 103,
    });

    expect(state.agentSummariesByRun.get(base.runId)).toEqual([
      expect.objectContaining({
        agentName: 'case-writer-agent',
        status: 'completed',
        activeInstanceCount: 0,
        instances: [expect.objectContaining({ instanceId: 'call-case-writer', status: 'completed' })],
      }),
    ]);

    state.applyRuntimeEvent({
      type: 'stream.event',
      ...base,
      event: {
        rawEventId: 4,
        eventType: 'assistant',
        eventData: {
          type: 'assistant',
          subagent_type: 'case-writer-agent',
          parent_tool_use_id: 'call-case-writer',
          content: 'late delivery message',
        },
        createdAt: 104,
      },
      createdAt: 104,
    });
    expect(state.agentSummariesByRun.get(base.runId)?.[0]).toEqual(expect.objectContaining({
      status: 'completed',
      activeInstanceCount: 0,
    }));
  });

  it('builds sorted agent view models from resolved config', () => {
    const config = {
      projectRoot: '/tmp/project',
      agentWorkspaces: {
        'z-master': '/tmp/project/.testspec/shared/agents/z-master',
        'a-reviewer': '/tmp/project/.testspec/shared/agents/a-reviewer',
      },
      masterAgent: 'z-master',
      agents: {
        'z-master': {
          description: 'Master',
          prompt: 'master prompt',
          skills: [],
        },
        'a-reviewer': {
          description: 'Reviewer',
          prompt: 'review prompt',
          skills: ['api-basic-validation'],
          args: {
            model: 'claude-opus-test',
          },
        },
      },
      workspace: {
        cwd: '/tmp/project',
        sharedDir: '/tmp/project/.testspec/shared',
        runDir: '/tmp/project/.testspec/runs',
        addDirs: ['/tmp/project'],
        sharedDirConfigured: true,
      },
    } as ResolvedGatewayConfig;

    expect(getAgentViews(config)).toEqual([
      {
        name: 'a-reviewer',
        description: 'Reviewer',
        prompt: 'review prompt',
        resolvedCwd: '/tmp/project/.testspec/shared/agents/a-reviewer',
        skills: ['api-basic-validation'],
        args: {
          model: 'claude-opus-test',
        },
        master: false,
      },
      {
        name: 'z-master',
        description: 'Master',
        prompt: 'master prompt',
        resolvedCwd: '/tmp/project/.testspec/shared/agents/z-master',
        skills: [],
        master: true,
      },
    ]);
  });

  it('connects the browser RPC client, bootstraps auth, and reduces pushed events', async () => {
    const previousWebSocket = (globalThis as typeof globalThis & { WebSocket?: unknown }).WebSocket;
    const storage = new Map<string, string>();
    const sockets: FakeWebSocket[] = [];

    class FakeWebSocket {
      readonly url: string;
      readyState = 0;
      sent: Array<Record<string, unknown>> = [];
      private readonly listeners = new Map<string, Array<(event?: { data: string }) => void>>();

      constructor(url: string) {
        this.url = url;
        sockets.push(this);
        queueMicrotask(() => {
          this.readyState = 1;
          this.emit('open');
        });
      }

      send(data: string): void {
        const frame = JSON.parse(data) as { id: number; method: string };
        this.sent.push(frame);
        if (frame.method === 'ui.bootstrap') {
          this.emitMessage({ id: frame.id, result: { token: 'ui-token' } });
        } else if (frame.method === 'subscribe') {
          this.emitMessage({ id: frame.id, result: { subscribed: true } });
        }
      }

      close(): void {
        this.readyState = 3;
        this.emit('close');
      }

      addEventListener(type: string, listener: (event?: { data: string }) => void): void {
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
      }

      emitMessage(payload: unknown): void {
        this.emit('message', { data: JSON.stringify(payload) });
      }

      private emit(type: string, event?: { data: string }): void {
        for (const listener of this.listeners.get(type) ?? []) {
          listener(event);
        }
      }
    }

    Object.defineProperty(globalThis, 'WebSocket', {
      configurable: true,
      value: FakeWebSocket,
    });

    try {
      const client = new BrowserRpcRuntimeClient({
        url: 'http://127.0.0.1:19000/rpc',
        bootstrapToken: 'boot-token',
        storage: {
          getItem: (key) => storage.get(key) ?? null,
          setItem: (key, value) => storage.set(key, value),
          removeItem: (key) => storage.delete(key),
        },
      });

      const seen: RuntimeEvent[] = [];
      client.onEvent((event) => seen.push(event));
      await client.connect();

      expect(sockets[0].url).toContain('bootstrap=boot-token');
      expect(storage.get('testspec.uiToken')).toBe('ui-token');
      expect(sockets[0].sent.map((frame) => frame.method)).toEqual(['ui.bootstrap', 'subscribe']);

      const event: RuntimeEvent = {
        type: 'run.queued',
        runId: 'run-browser',
        sessionId: 'session-browser',
        agent: 'testspec-master',
        status: 'queued',
        createdAt: 200,
      };
      sockets[0].emitMessage({ method: 'event', params: event });
      expect(seen).toEqual([event]);
      expect(client.state.activeRunId).toBe('run-browser');
    } finally {
      Object.defineProperty(globalThis, 'WebSocket', {
        configurable: true,
        value: previousWebSocket,
      });
    }
  });

  it('coalesces concurrent connect attempts onto a single socket', async () => {
    const previousWebSocket = (globalThis as typeof globalThis & { WebSocket?: unknown }).WebSocket;
    const sockets: Array<{
      url: string;
      readyState: number;
      sent: Array<Record<string, unknown>>;
      open: () => void;
      emitMessage: (payload: unknown) => void;
      close: () => void;
      addEventListener: (type: string, listener: (event?: { data: string }) => void) => void;
    }> = [];

    class ControlledSocket {
      readonly url: string;
      readyState = 0;
      readonly sent: Array<Record<string, unknown>> = [];
      private readonly listeners = new Map<string, Array<(event?: { data: string }) => void>>();

      constructor(url: string) {
        this.url = url;
        sockets.push(this);
      }

      send(data: string): void {
        const frame = JSON.parse(data) as { id: number; method: string };
        this.sent.push(frame);
        if (frame.method === 'ui.bootstrap') {
          this.emitMessage({ id: frame.id, result: { token: 'ui-token' } });
        } else if (frame.method === 'subscribe') {
          this.emitMessage({ id: frame.id, result: { subscribed: true } });
        }
      }

      close(): void {
        this.readyState = 3;
        this.emit('close');
      }

      addEventListener(type: string, listener: (event?: { data: string }) => void): void {
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
      }

      emitMessage(payload: unknown): void {
        this.emit('message', { data: JSON.stringify(payload) });
      }

      open(): void {
        this.readyState = 1;
        this.emit('open');
      }

      private emit(type: string, event?: { data: string }): void {
        for (const listener of this.listeners.get(type) ?? []) {
          listener(event);
        }
      }
    }

    Object.defineProperty(globalThis, 'WebSocket', {
      configurable: true,
      value: ControlledSocket,
    });

    try {
      const client = new BrowserRpcRuntimeClient({
        url: 'http://127.0.0.1:19001/rpc',
        bootstrapToken: 'boot-token',
        storage: {
          getItem: () => null,
          setItem: () => undefined,
          removeItem: () => undefined,
        },
      });

      // Two connect() calls before the socket opens must share one socket.
      const first = client.connect();
      const second = client.connect();
      expect(sockets.length).toBe(1);
      sockets[0].open();
      await Promise.all([first, second]);

      expect(sockets.length).toBe(1);
      expect(sockets[0].sent.map((frame) => frame.method)).toEqual(['ui.bootstrap', 'subscribe']);
    } finally {
      Object.defineProperty(globalThis, 'WebSocket', {
        configurable: true,
        value: previousWebSocket,
      });
    }
  });

  it('rejects a call when the server never responds within the timeout', async () => {
    const previousWebSocket = (globalThis as typeof globalThis & { WebSocket?: unknown }).WebSocket;

    class SlowSocket {
      readonly url: string;
      readyState = 0;
      private readonly listeners = new Map<string, Array<(event?: { data: string }) => void>>();

      constructor(url: string) {
        this.url = url;
        queueMicrotask(() => {
          this.readyState = 1;
          this.emit('open');
        });
      }

      send(data: string): void {
        const frame = JSON.parse(data) as { id: number; method: string };
        if (frame.method === 'ui.bootstrap') {
          this.emitMessage({ id: frame.id, result: { token: 'ui-token' } });
        } else if (frame.method === 'subscribe') {
          this.emitMessage({ id: frame.id, result: { subscribed: true } });
        }
        // Other methods get no response -> triggers the call timeout.
      }

      close(): void {
        this.readyState = 3;
        this.emit('close');
      }

      addEventListener(type: string, listener: (event?: { data: string }) => void): void {
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
      }

      emitMessage(payload: unknown): void {
        this.emit('message', { data: JSON.stringify(payload) });
      }

      private emit(type: string, event?: { data: string }): void {
        for (const listener of this.listeners.get(type) ?? []) {
          listener(event);
        }
      }
    }

    Object.defineProperty(globalThis, 'WebSocket', {
      configurable: true,
      value: SlowSocket,
    });

    try {
      const client = new BrowserRpcRuntimeClient({
        url: 'http://127.0.0.1:19002/rpc',
        bootstrapToken: 'boot-token',
        storage: {
          getItem: () => null,
          setItem: () => undefined,
          removeItem: () => undefined,
        },
        callTimeoutMs: 50,
      });
      await client.connect();
      await expect(client.call('getEffectiveConfig')).rejects.toThrow(/timed out/);
    } finally {
      Object.defineProperty(globalThis, 'WebSocket', {
        configurable: true,
        value: previousWebSocket,
      });
    }
  });
});
