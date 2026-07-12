import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { ProjectTrustRegistry } from '../../src/gateway/trust/index.js';

describe('ProjectTrustRegistry', () => {
  it('trusts and untrusts project roots', () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-trust-'));
    const projectRoot = path.join(dataDir, 'repo');

    try {
      const registry = new ProjectTrustRegistry(dataDir);

      expect(registry.isTrusted(projectRoot)).toBe(false);
      registry.trust(projectRoot);
      expect(registry.isTrusted(projectRoot)).toBe(true);
      registry.untrust(projectRoot);
      expect(registry.isTrusted(projectRoot)).toBe(false);
    } finally {
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });
});
