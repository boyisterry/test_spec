import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

import { loadGatewayConfig } from '../../../src/gateway/config/index.js';
import { acquireGatewaySessionLock, GatewayRunController } from '../../../src/gateway/orchestrator/index.js';
import { GatewaySqliteStore } from '../../../src/gateway/store/index.js';
import { createGatewayProject } from '../helpers/fake-claude.js';

describe('gateway failure contracts', () => {
  it('marks spawn failures as failed and releases the session lock', async () => {
    const { projectRoot } = createGatewayProject({
      prefix: 'testspec-gateway-failure-',
      fakeClaudePath: path.join('/definitely-missing', 'claude'),
    });

    try {
      const controller = new GatewayRunController();

      await expect(controller.run({
        projectRoot,
        prompt: 'will fail',
        sessionId: 'session-spawn-fail',
        trustProject: true,
      })).rejects.toThrow();

      const config = loadGatewayConfig(projectRoot);
      const store = new GatewaySqliteStore(path.join(config.server.dataDir, 'gateway.db'));
      try {
        expect(store.getSession('session-spawn-fail')?.status).toBe('failed');
        expect(store.listRuns('session-spawn-fail')).toEqual([
          expect.objectContaining({
            status: 'failed',
            error: expect.stringMatching(/ENOENT|spawn/),
          }),
        ]);
      } finally {
        store.close();
      }

      const lock = acquireGatewaySessionLock(config.server.dataDir, 'session-spawn-fail');
      lock.release();
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });
});
