import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as net from 'node:net';

import { loadGatewayConfig } from '../../src/gateway/config/index.js';
import {
  clearGatewayState,
  consumeGatewayBootstrapToken,
  createGatewayBootstrapToken,
  startGatewayServer,
} from '../../src/gateway/server/index.js';
import { ProjectTrustRegistry } from '../../src/gateway/trust/index.js';
import {
  createGatewayProject,
  fakeClaudeEnv,
} from './helpers/fake-claude.js';

interface RpcClient {
  call(method: string, params?: Record<string, unknown>): Promise<unknown>;
  waitFor(predicate: (message: Record<string, unknown>) => boolean, timeoutMs?: number): Promise<Record<string, unknown>>;
  all(): Record<string, unknown>[];
  close(): Promise<void>;
}

function listen(server: net.Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
}

function close(server: { close(callback?: (error?: Error) => void): void }): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error?: Error) => {
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    });
  });
}

async function getFreePort(): Promise<number> {
  const server = net.createServer();
  await listen(server, 0);
  const address = server.address();
  await close(server);
  if (!address || typeof address === 'string') {
    throw new Error('Unable to allocate test port');
  }
  return address.port;
}

function withFakeClaudeEnv<T>(env: NodeJS.ProcessEnv, run: () => Promise<T>): Promise<T> {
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function openRpcClient(url: string): Promise<RpcClient> {
  const WebSocketCtor = (globalThis as typeof globalThis & { WebSocket?: new (url: string) => WebSocket }).WebSocket;
  if (!WebSocketCtor) {
    throw new Error('WebSocket is not available in this Node.js runtime');
  }

  const socket = new WebSocketCtor(url);
  const messages: Record<string, unknown>[] = [];
  const waiters = new Set<{
    predicate: (message: Record<string, unknown>) => boolean;
    resolve: (message: Record<string, unknown>) => void;
    timer: NodeJS.Timeout;
  }>();
  const pending = new Map<number, {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
  }>();
  let nextId = 1;

  const rememberMessage = (message: Record<string, unknown>): void => {
    messages.push(message);
    for (const waiter of [...waiters]) {
      if (waiter.predicate(message)) {
        waiters.delete(waiter);
        clearTimeout(waiter.timer);
        waiter.resolve(message);
      }
    }
  };

  socket.addEventListener('message', (event: MessageEvent) => {
    const payload = JSON.parse(String(event.data)) as unknown;
    if (!isRecord(payload)) {
      return;
    }

    if (typeof payload.id === 'number') {
      const deferred = pending.get(payload.id);
      if (!deferred) {
        return;
      }
      pending.delete(payload.id);
      if (isRecord(payload.error)) {
        const error = new Error(String(payload.error.message ?? 'RPC failed')) as Error & { code?: string };
        if (typeof payload.error.code === 'string') {
          error.code = payload.error.code;
        }
        deferred.reject(error);
      } else {
        deferred.resolve(payload.result);
      }
      return;
    }

    rememberMessage(payload);
  });

  await new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => resolve(), { once: true });
    socket.addEventListener('error', () => reject(new Error('WebSocket connection failed')), { once: true });
  });

  return {
    call(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
      const id = nextId++;
      socket.send(JSON.stringify({ id, method, params }));
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
      });
    },
    waitFor(
      predicate: (message: Record<string, unknown>) => boolean,
      timeoutMs = 3000
    ): Promise<Record<string, unknown>> {
      const existing = messages.find(predicate);
      if (existing) {
        return Promise.resolve(existing);
      }
      return new Promise((resolve, reject) => {
        const waiter = {
          predicate,
          resolve,
          timer: setTimeout(() => {
            waiters.delete(waiter);
            reject(new Error('Timed out waiting for RPC message'));
          }, timeoutMs),
        };
        waiters.add(waiter);
      });
    },
    all(): Record<string, unknown>[] {
      return [...messages];
    },
    close(): Promise<void> {
      if (socket.readyState === socket.CLOSED) {
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        socket.addEventListener('close', () => resolve(), { once: true });
        socket.close();
        setTimeout(resolve, 1000).unref();
      });
    },
  };
}

describe('gateway service RPC host', () => {
  it('does not serve a browser client from the local service host', async () => {
    const port = await getFreePort();
    const { projectRoot } = createGatewayProject({ prefix: 'testspec-gateway-rpc-', port });
    const config = loadGatewayConfig(projectRoot);
    const server = await startGatewayServer(config);

    try {
      const html = await fetch(`http://${config.server.host}:${config.server.port}/`);
      expect(html.status).toBe(401);

      const app = await fetch(`http://${config.server.host}:${config.server.port}/client/web/app.js`);
      expect(app.status).toBe(401);

      const browserClient = await fetch(`http://${config.server.host}:${config.server.port}/client/core/browser-rpc-client.js`);
      expect(browserClient.status).toBe(401);

      const configResponse = await fetch(`http://${config.server.host}:${config.server.port}/config/effective`);
      expect(configResponse.status).toBe(401);
    } finally {
      clearGatewayState(config.server.dataDir, config.projectRoot);
      await close(server);
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('accepts one-time bootstrap RPC, runs Claude, and exposes persisted conversation state', async () => {
    const port = await getFreePort();
    const { projectRoot } = createGatewayProject({ prefix: 'testspec-gateway-rpc-', port });
    const config = loadGatewayConfig(projectRoot);
    new ProjectTrustRegistry(config.server.dataDir).trust(config.projectRoot);
    const server = await startGatewayServer(config);
    let client: RpcClient | undefined;

    try {
      const bootstrap = createGatewayBootstrapToken(config.server.dataDir);
      client = await openRpcClient(`ws://${config.server.host}:${config.server.port}/rpc?bootstrap=${bootstrap}`);

      await client.waitFor((message) => message.method === 'ready');
      await expect(client.call('getEffectiveConfig')).rejects.toThrow('Call ui.bootstrap before using service RPC methods');
      await expect(client.call('ui.bootstrap')).resolves.toEqual({
        token: expect.any(String),
      });
      expect(consumeGatewayBootstrapToken(config.server.dataDir, bootstrap)).toBe(false);

      await expect(client.call('getEffectiveConfig')).resolves.toEqual(expect.objectContaining({
        projectRoot: config.projectRoot,
      }));
      await expect(client.call('getPrompt', { promptId: 'append' })).resolves.toEqual(expect.objectContaining({
        source: 'generated',
        content: expect.stringContaining('spec-reviewer'),
      }));
      await expect(client.call('updateSkill', {
        skillId: 'rpc-skill',
        content: 'RPC skill document',
      })).resolves.toEqual(expect.objectContaining({
        source: 'project',
        content: 'RPC skill document',
      }));
      await expect(client.call('getSkill', { skillId: 'rpc-skill' })).resolves.toEqual(expect.objectContaining({
        source: 'project',
        content: 'RPC skill document',
      }));
      await expect(client.call('updatePrompt', {
        promptId: 'testspec-master',
        content: 'RPC master prompt',
      })).resolves.toEqual(expect.objectContaining({
        source: 'project',
        content: 'RPC master prompt',
      }));
      const importedSkillPath = `${projectRoot}/rpc-imported-skill.md`;
      fs.writeFileSync(importedSkillPath, 'RPC imported skill');
      await expect(client.call('importSkill', {
        sourcePath: importedSkillPath,
        skillId: 'rpc-imported-skill',
      })).resolves.toEqual(expect.objectContaining({
        id: 'rpc-imported-skill',
        source: 'project',
      }));
      await expect(client.call('listSkills')).resolves.toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 'rpc-imported-skill', source: 'project' }),
      ]));
      await expect(client.call('updateAgent', {
        agentName: 'rpc-reviewer',
        description: 'RPC reviewer',
        prompt: 'RPC reviewer prompt',
        skills: ['rpc-imported-skill'],
      })).resolves.toEqual(expect.objectContaining({
        agents: expect.objectContaining({
          'rpc-reviewer': expect.objectContaining({
            description: 'RPC reviewer',
            prompt: 'RPC reviewer prompt',
            skills: ['rpc-imported-skill'],
          }),
        }),
      }));
      await expect(client.call('setMasterAgent', { agentName: 'rpc-reviewer' })).resolves.toEqual(expect.objectContaining({
        masterAgent: 'rpc-reviewer',
      }));
      await expect(client.call('removeAgent', { agentName: 'rpc-reviewer' })).rejects.toThrow('Cannot remove master agent');
      await expect(client.call('setMasterAgent', { agentName: 'testspec-master' })).resolves.toEqual(expect.objectContaining({
        masterAgent: 'testspec-master',
      }));
      await expect(client.call('removeAgent', { agentName: 'rpc-reviewer' })).resolves.toEqual(expect.objectContaining({
        agents: expect.not.objectContaining({
          'rpc-reviewer': expect.anything(),
        }),
      }));
      await expect(client.call('subscribe')).resolves.toEqual({ subscribed: true });

      await withFakeClaudeEnv(fakeClaudeEnv({
        lines: [
          { type: 'assistant_delta', agentName: 'spec-reviewer', delta: { text: 'review ' } },
          { type: 'assistant_delta', agentName: 'spec-reviewer', delta: { text: 'complete' } },
          { type: 'assistant', agentName: 'spec-reviewer', content: 'review complete' },
          { type: 'result', subtype: 'success' },
        ],
      }), async () => {
        const handle = await client.call('sendMessage', { prompt: 'review spec' });
        expect(handle).toEqual(expect.objectContaining({
          status: 'queued',
          agent: 'testspec-master',
        }));
        expect(isRecord(handle)).toBe(true);
        const sessionId = isRecord(handle) ? String(handle.sessionId) : '';
        const runId = isRecord(handle) ? String(handle.runId) : '';

        await client.waitFor((message) => {
          if (message.method !== 'event' || !isRecord(message.params)) {
            return false;
          }
          return message.params.type === 'run.completed' && message.params.runId === runId;
        }, 5000);

        await expect(client.call('getSessionMessages', { sessionId })).resolves.toEqual([
          expect.objectContaining({ role: 'user', content: 'review spec' }),
          expect.objectContaining({ role: 'assistant', content: 'review complete' }),
        ]);
        await expect(client.call('listRunEvents', { runId })).resolves.toEqual([
          expect.objectContaining({
            agentName: 'spec-reviewer',
            eventKind: 'message',
            content: 'review complete',
          }),
          expect.objectContaining({ eventKind: 'completed' }),
        ]);
        await expect(client.call('listSessions', { limit: 10 })).resolves.toEqual([
          expect.objectContaining({ id: sessionId, status: 'completed' }),
        ]);
        await expect(client.call('updateSessionTitle', {
          sessionId,
          title: 'Review session',
        })).resolves.toEqual(expect.objectContaining({
          id: sessionId,
          metadata: expect.objectContaining({ title: 'Review session' }),
        }));
        await expect(client.call('getSession', { sessionId })).resolves.toEqual(expect.objectContaining({
          id: sessionId,
          metadata: expect.objectContaining({ title: 'Review session' }),
        }));
        await expect(client.call('deleteSession', { sessionId })).resolves.toEqual({ deleted: true });
        await expect(client.call('getSession', { sessionId })).resolves.toBeNull();
      });
    } finally {
      await client?.close();
      clearGatewayState(config.server.dataDir, config.projectRoot);
      await close(server);
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('replaces the prior subscription when a connection subscribes again', async () => {
    const port = await getFreePort();
    const { projectRoot } = createGatewayProject({ prefix: 'testspec-gateway-rpc-', port });
    const config = loadGatewayConfig(projectRoot);
    new ProjectTrustRegistry(config.server.dataDir).trust(config.projectRoot);
    const server = await startGatewayServer(config);
    let client: RpcClient | undefined;

    try {
      const bootstrap = createGatewayBootstrapToken(config.server.dataDir);
      client = await openRpcClient(`ws://${config.server.host}:${config.server.port}/rpc?bootstrap=${bootstrap}`);
      await client.call('ui.bootstrap');
      await client.call('subscribe');
      await client.call('subscribe');

      await withFakeClaudeEnv(fakeClaudeEnv({
        lines: [{ type: 'result', subtype: 'success' }],
      }), async () => {
        const handle = await client.call('sendMessage', { prompt: 'one-shot' });
        const runId = isRecord(handle) ? String(handle.runId) : '';
        await client.waitFor((message) => message.method === 'event'
          && isRecord(message.params)
          && message.params.type === 'run.queued'
          && message.params.runId === runId);
      });

      const queuedEvents = client.all().filter((message) => message.method === 'event'
        && isRecord(message.params)
        && message.params.type === 'run.queued');
      expect(queuedEvents.length).toBe(1);
    } finally {
      await client?.close();
      clearGatewayState(config.server.dataDir, config.projectRoot);
      await close(server);
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('rejects concurrent sendMessage calls for the same active session with a typed conflict', async () => {
    const port = await getFreePort();
    const { projectRoot } = createGatewayProject({ prefix: 'testspec-gateway-rpc-', port });
    const config = loadGatewayConfig(projectRoot);
    new ProjectTrustRegistry(config.server.dataDir).trust(config.projectRoot);
    const server = await startGatewayServer(config);
    let client: RpcClient | undefined;

    try {
      const bootstrap = createGatewayBootstrapToken(config.server.dataDir);
      client = await openRpcClient(`ws://${config.server.host}:${config.server.port}/rpc?bootstrap=${bootstrap}`);
      await client.call('ui.bootstrap');
      await client.call('subscribe');

      await withFakeClaudeEnv(fakeClaudeEnv({
        startDelayMs: 750,
        lines: [
          { type: 'assistant_delta', delta: { text: 'first done' } },
          { type: 'result', subtype: 'success' },
        ],
      }), async () => {
        const first = await client.call('sendMessage', {
          prompt: 'first',
          sessionId: 'same-session',
        });
        expect(first).toEqual(expect.objectContaining({
          status: 'queued',
          sessionId: 'same-session',
        }));

        const conflict = await client.call('sendMessage', {
          prompt: 'second',
          sessionId: 'same-session',
        }).then(
          () => undefined,
          (error: Error & { code?: string }) => error
        );
        expect(conflict).toBeDefined();
        expect(conflict?.message).toContain('already active for session same-session');
        expect(conflict?.code).toBe('session_conflict');
      });
    } finally {
      await client?.close();
      clearGatewayState(config.server.dataDir, config.projectRoot);
      await close(server);
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });
});
