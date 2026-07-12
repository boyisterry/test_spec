import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as net from 'node:net';

import { loadGatewayConfig } from '../../src/gateway/config/index.js';
import {
  clearGatewayState,
  readGatewayState,
  startGatewayServer,
} from '../../src/gateway/server/index.js';
import { createGatewayProject } from './helpers/fake-claude.js';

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

describe('gateway service host lifecycle', () => {
  it('starts a real local host, responds to /health, and writes project-scoped state', async () => {
    const port = await getFreePort();
    const { projectRoot } = createGatewayProject({ prefix: 'testspec-gateway-host-', port });
    const config = loadGatewayConfig(projectRoot);
    const server = await startGatewayServer(config);

    try {
      const response = await fetch(`http://${config.server.host}:${config.server.port}/health`);
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual(expect.objectContaining({
        ok: true,
        projectRoot,
      }));
      expect(readGatewayState(config.server.dataDir, projectRoot)).toEqual(expect.objectContaining({
        port,
        projectRoot,
      }));
    } finally {
      clearGatewayState(config.server.dataDir, projectRoot);
      await close(server);
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('reports a clear error when the configured port is already occupied', async () => {
    const port = await getFreePort();
    const occupied = net.createServer();
    await listen(occupied, port);

    const { projectRoot } = createGatewayProject({ prefix: 'testspec-gateway-host-', port });
    const config = loadGatewayConfig(projectRoot);

    try {
      await expect(startGatewayServer(config)).rejects.toThrow(new RegExp(`Port .*${port}.*already in use`));
    } finally {
      await close(occupied);
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });
});
