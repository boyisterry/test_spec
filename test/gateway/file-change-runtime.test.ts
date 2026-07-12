import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

import { loadGatewayConfig } from '../../src/gateway/config/index.js';
import { TestSpecRuntimeService, type RuntimeEvent } from '../../src/gateway/service/index.js';
import { ProjectTrustRegistry } from '../../src/gateway/trust/index.js';
import { createGatewayProject, fakeClaudeEnv } from './helpers/fake-claude.js';

function withEnv<T>(env: NodeJS.ProcessEnv, run: () => Promise<T>): Promise<T> {
  const previous: Record<string, string | undefined> = {};
  for (const key of Object.keys(env)) {
    previous[key] = process.env[key];
    process.env[key] = env[key];
  }
  return run().finally(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });
}

describe('runtime file change events', () => {
  it('emits and persists file changes observed during a run', async () => {
    const { projectRoot } = createGatewayProject({ prefix: 'testspec-file-runtime-' });
    const config = loadGatewayConfig(projectRoot);
    new ProjectTrustRegistry(config.server.dataDir).trust(config.projectRoot);
    const service = new TestSpecRuntimeService(config);
    const events: RuntimeEvent[] = [];

    try {
      const done = new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Timed out waiting for runtime completion')), 5000);
        service.subscribe({}, (event) => {
          events.push(event);
          if (event.type === 'run.completed' || event.type === 'run.failed' || event.type === 'run.cancelled') {
            clearTimeout(timeout);
            resolve();
          }
        });
      });

      await withEnv(fakeClaudeEnv({
        fileWrites: [
          { path: 'generated.md', content: 'hello\n', delayMs: 50 },
        ],
        endDelayMs: 1800,
      }), async () => {
        service.sendMessage({ prompt: 'write a file' });
        await done;
      });

      const handle = events.find((event) => event.type === 'run.queued');
      expect(handle?.runId).toBeTruthy();
      const runId = handle?.runId ?? '';
      const fileChangeEvent = events.find((event) => event.type === 'run.file_changes');
      expect(fileChangeEvent?.fileChanges).toEqual([
        expect.objectContaining({
          path: '.testspec/shared/agents/testspec-master/generated.md',
          changeKind: 'created',
        }),
      ]);
      expect(service.listRunFileChanges(runId)).toEqual([
        expect.objectContaining({
          path: '.testspec/shared/agents/testspec-master/generated.md',
          changeKind: 'created',
        }),
      ]);
      const generatedPath = path.join(projectRoot, '.testspec', 'shared', 'agents', 'testspec-master', 'generated.md');
      expect(fs.existsSync(generatedPath)).toBe(true);
      expect(service.readFilePreview(generatedPath)).toEqual(expect.objectContaining({
        content: 'hello\n',
        truncated: false,
        binary: false,
      }));
      expect(() => service.readFilePreview(path.join(projectRoot, '..', 'outside.md'))).toThrow(/restricted/);
    } finally {
      service.close();
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  }, 10_000);
});
