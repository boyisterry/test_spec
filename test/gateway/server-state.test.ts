import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  clearGatewayState,
  getGatewayStatePath,
  readGatewayState,
  writeGatewayState,
} from '../../src/gateway/server/index.js';

describe('gateway server state', () => {
  it('stores service host state per project root', () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-state-'));
    const projectA = path.join(dataDir, 'project-a');
    const projectB = path.join(dataDir, 'project-b');

    try {
      writeGatewayState(dataDir, {
        pid: process.pid,
        port: 19001,
        host: '127.0.0.1',
        projectRoot: projectA,
        startedAt: Date.now(),
      });

      expect(readGatewayState(dataDir, projectA)?.projectRoot).toBe(projectA);
      expect(readGatewayState(dataDir, projectB)).toBeNull();
      expect(getGatewayStatePath(dataDir, projectA)).not.toBe(getGatewayStatePath(dataDir, projectB));

      clearGatewayState(dataDir, projectA);
      expect(readGatewayState(dataDir, projectA)).toBeNull();
    } finally {
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });
});
