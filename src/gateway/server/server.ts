import { execFileSync } from 'node:child_process';
import * as http from 'node:http';

import { assertGatewaySharedDirConfigured, type ResolvedGatewayConfig } from '../config/index.js';
import { cleanupGatewayRuntimeDirs } from '../materializer/index.js';
import { TestSpecRuntimeService } from '../service/index.js';
import { assertNodeSqliteAvailable } from '../store/sqlite-capability.js';
import { attachGatewayRpc } from './rpc.js';
import { ensureGatewayToken } from './token.js';
import { clearGatewayState, writeGatewayState } from './state.js';

const serverServices = new WeakMap<http.Server, TestSpecRuntimeService>();

function sendJson(response: http.ServerResponse, statusCode: number, payload: unknown): void {
  response.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8' });
  response.end(`${JSON.stringify(payload)}\n`);
}

function isAuthorized(request: http.IncomingMessage, token: string): boolean {
  return request.headers.authorization === `Bearer ${token}`;
}

function closeAttachedService(server: http.Server): void {
  const service = serverServices.get(server);
  if (!service) {
    return;
  }
  serverServices.delete(server);
  service.close();
}

export function createGatewayServer(
  config: ResolvedGatewayConfig,
  service = new TestSpecRuntimeService(config)
): http.Server {
  const token = ensureGatewayToken(config.server.dataDir);
  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? '127.0.0.1'}`);

    if (url.pathname === '/health') {
      sendJson(response, 200, {
        ok: true,
        projectRoot: config.projectRoot,
        pid: process.pid,
      });
      return;
    }

    if (!isAuthorized(request, token)) {
      sendJson(response, 401, { error: 'unauthorized' });
      return;
    }

    if (url.pathname === '/config/effective') {
      sendJson(response, 200, config);
      return;
    }

    sendJson(response, 404, { error: 'not_found' });
  });

  serverServices.set(server, service);
  server.once('close', () => {
    closeAttachedService(server);
  });
  attachGatewayRpc({ server, config, service });
  return server;
}

function findPortOwner(port: number): string | undefined {
  try {
    if (process.platform === 'win32') {
      const output = execFileSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf-8' });
      const line = output
        .split(/\r?\n/)
        .find((entry) => entry.includes(`:${port}`) && entry.toUpperCase().includes('LISTENING'));
      return line?.trim().split(/\s+/).at(-1);
    }

    const output = execFileSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf-8' });
    return output.trim().split(/\r?\n/).filter(Boolean).at(0);
  } catch {
    return undefined;
  }
}

function describeServerError(error: NodeJS.ErrnoException, config: ResolvedGatewayConfig): Error {
  if (error.code !== 'EADDRINUSE') {
    return error;
  }

  const ownerPid = findPortOwner(config.server.port);
  const owner = ownerPid ? ` by PID ${ownerPid}` : '';
  return new Error(`Port ${config.server.host}:${config.server.port} is already in use${owner}.`);
}

export async function startGatewayServer(config: ResolvedGatewayConfig): Promise<http.Server> {
  assertGatewaySharedDirConfigured(config);
  await assertNodeSqliteAvailable();
  await cleanupGatewayRuntimeDirs(config.server.dataDir);
  const server = createGatewayServer(config);
  return new Promise((resolve, reject) => {
    const onError = (error: NodeJS.ErrnoException): void => {
      closeAttachedService(server);
      reject(describeServerError(error, config));
    };
    server.on('error', onError);
    server.listen(config.server.port, config.server.host, () => {
      writeGatewayState(config.server.dataDir, {
        pid: process.pid,
        port: config.server.port,
        host: config.server.host,
        projectRoot: config.projectRoot,
        startedAt: Date.now(),
      });
      server.off('error', onError);
      server.on('error', (error) => {
        console.warn(`TestSpec service host error: ${(error as Error).message}`);
      });
      resolve(server);
    });
  });
}

export function installGatewayShutdownHandlers(config: ResolvedGatewayConfig, server: http.Server): void {
  const shutdown = (): void => {
    clearGatewayState(config.server.dataDir, config.projectRoot);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
