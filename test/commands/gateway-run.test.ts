import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { runCLI } from '../helpers/run-cli.js';

function createFakeClaude(projectRoot: string): string {
  const fakeClaude = path.join(projectRoot, 'fake-claude.mjs');
  fs.writeFileSync(
    fakeClaude,
    `#!/usr/bin/env node
console.log(JSON.stringify({ type: 'assistant_delta', delta: { text: 'hello ' } }));
console.log(JSON.stringify({ type: 'assistant_delta', delta: { text: 'world' } }));
console.log(JSON.stringify({ type: 'result', subtype: 'success' }));
`
  );
  fs.chmodSync(fakeClaude, 0o755);
  return fakeClaude;
}

function createGatewayProject(): { projectRoot: string; fakeClaude: string } {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-cli-'));
  const fakeClaude = createFakeClaude(projectRoot);
  fs.mkdirSync(path.join(projectRoot, 'testspec'), { recursive: true });
  fs.writeFileSync(
    path.join(projectRoot, 'testspec', 'config.yaml'),
    `schema: testspec
gateway:
  server:
    dataDir: .testspec/data
  claude:
    executable: ${JSON.stringify(fakeClaude)}
  workspace:
    cwd: .
    sharedDir: .testspec/shared
    runDir: .testspec/runs
    addDirs:
      - .
  masterAgent: testspec-master
  agents:
    testspec-master:
      description: Master
      prompt: Master prompt
`
  );
  return { projectRoot, fakeClaude };
}

describe('gateway run command', () => {
  it('runs configured fake Claude in-process and writes records', async () => {
    const { projectRoot } = createGatewayProject();

    try {
      const result = await runCLI(['run', '--trust-project', 'make greeting'], {
        cwd: projectRoot,
        timeoutMs: 10000,
      });

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('hello world');
      expect(result.stdout).toContain('Run completed:');
      expect(fs.existsSync(path.join(projectRoot, '.testspec', 'data', 'gateway.db'))).toBe(true);
      const runDirs = fs.readdirSync(path.join(projectRoot, '.testspec', 'runs'));
      expect(runDirs.length).toBe(1);
      expect(fs.existsSync(path.join(projectRoot, '.testspec', 'runs', runDirs[0], 'events.ndjson'))).toBe(true);
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('reports service status when no host is running', async () => {
    const { projectRoot } = createGatewayProject();

    try {
      const result = await runCLI(['service', 'status'], {
        cwd: projectRoot,
        timeoutMs: 10000,
      });

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('Service is not running.');
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('keeps gateway status as a compatibility alias', async () => {
    const { projectRoot } = createGatewayProject();

    try {
      const result = await runCLI(['gateway', 'status'], {
        cwd: projectRoot,
        timeoutMs: 10000,
      });

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('Gateway is not running.');
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });
});
