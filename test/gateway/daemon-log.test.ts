import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  closeGatewayDaemonLogFile,
  createGatewayDaemonLogFile,
} from '../../src/gateway/server/index.js';

describe('gateway daemon logs', () => {
  it('creates a daemon log file under the gateway data directory', () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-daemon-log-'));

    try {
      const logFile = createGatewayDaemonLogFile(dataDir, 'service');
      fs.writeSync(logFile.fd, 'daemon child output\n');
      closeGatewayDaemonLogFile(logFile);

      expect(logFile.path.startsWith(path.join(dataDir, 'logs'))).toBe(true);
      const content = fs.readFileSync(logFile.path, 'utf-8');
      expect(content).toContain('TestSpec service daemon log');
      expect(content).toContain('daemon child output');
    } finally {
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });
});
