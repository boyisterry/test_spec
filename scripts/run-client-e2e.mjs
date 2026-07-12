#!/usr/bin/env node

import { spawnSync } from 'node:child_process';

const build = spawnSync('npm', ['run', 'build'], { stdio: 'inherit' });
if (build.status !== 0) {
  process.exit(build.status ?? 1);
}

const test = spawnSync('npx', ['vitest', 'run', 'test/client/electron-smoke.test.ts'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    TESTSPEC_RUN_ELECTRON_SMOKE: '1',
  },
});

process.exit(test.status ?? 1);

