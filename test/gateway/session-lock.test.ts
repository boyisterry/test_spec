import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { acquireGatewaySessionLock, GatewaySessionConflictError } from '../../src/gateway/orchestrator/index.js';

describe('gateway session lock', () => {
  it('rejects concurrent locks for the same session and releases cleanly', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-lock-'));

    try {
      const lock = acquireGatewaySessionLock(tempDir, 'session-1');

      expect(() => acquireGatewaySessionLock(tempDir, 'session-1')).toThrow(GatewaySessionConflictError);

      lock.release();
      const nextLock = acquireGatewaySessionLock(tempDir, 'session-1');
      nextLock.release();
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('cleans stale lock directories when the owner process is gone', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-lock-'));

    try {
      const lock = acquireGatewaySessionLock(tempDir, 'session-1');
      fs.writeFileSync(
        path.join(lock.lockPath, 'owner.json'),
        `${JSON.stringify({ pid: 99999999, sessionId: 'session-1', createdAt: Date.now() })}\n`,
        'utf-8'
      );

      const nextLock = acquireGatewaySessionLock(tempDir, 'session-1');
      nextLock.release();
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
