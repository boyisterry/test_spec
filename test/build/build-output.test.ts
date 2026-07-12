import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import path from 'node:path';

import { requiredBuildOutputs } from '../../scripts/build/verify.mjs';

describe('build outputs', () => {
  it('includes runtime, desktop renderer, and browser web console artifacts', () => {
    for (const relativePath of requiredBuildOutputs) {
      expect(existsSync(path.join(process.cwd(), relativePath)), relativePath).toBe(true);
    }
  });
});
