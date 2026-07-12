import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  createGatewayBootstrapToken,
  consumeGatewayBootstrapToken,
  ensureGatewayToken,
  getGatewayTokenPath,
} from '../../src/gateway/server/index.js';

describe('gateway tokens', () => {
  it('creates short-lived bootstrap tokens without exposing the persistent token', () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-token-'));

    try {
      const persistentToken = ensureGatewayToken(dataDir);
      const bootstrapToken = createGatewayBootstrapToken(dataDir);

      expect(bootstrapToken).not.toBe(persistentToken);
      expect(fs.readFileSync(getGatewayTokenPath(dataDir), 'utf-8')).toContain(persistentToken);

      const bootstrapFiles = fs.readdirSync(path.join(dataDir, 'bootstrap'));
      expect(bootstrapFiles).toHaveLength(1);
      expect(fs.readFileSync(path.join(dataDir, 'bootstrap', bootstrapFiles[0]), 'utf-8')).not.toContain(bootstrapToken);
      expect(consumeGatewayBootstrapToken(dataDir, bootstrapToken)).toBe(true);
      expect(consumeGatewayBootstrapToken(dataDir, bootstrapToken)).toBe(false);
    } finally {
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });
});
