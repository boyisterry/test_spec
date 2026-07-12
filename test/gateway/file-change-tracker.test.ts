import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { FileChangeTracker } from '../../src/gateway/runtime/index.js';
import { GatewaySqliteStore } from '../../src/gateway/store/index.js';

function createStore(tempDir: string): GatewaySqliteStore {
  const store = new GatewaySqliteStore(path.join(tempDir, 'gateway.db'));
  const now = Date.now();
  store.createSession({
    id: 'session-1',
    agent: 'testspec-master',
    status: 'running',
    createdAt: now,
    updatedAt: now,
  });
  store.createRun({
    id: 'run-1',
    sessionId: 'session-1',
    agent: 'testspec-master',
    status: 'running',
    cwd: tempDir,
    prompt: 'track files',
    createdAt: now,
  });
  return store;
}

describe('FileChangeTracker', () => {
  it('detects created, modified, and deleted files while ignoring noisy paths', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-file-tracker-'));
    const workDir = path.join(tempDir, 'work');
    fs.mkdirSync(workDir, { recursive: true });
    fs.writeFileSync(path.join(workDir, 'existing.md'), 'one\n', 'utf-8');
    fs.mkdirSync(path.join(workDir, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(workDir, '.claude', 'ignored.md'), 'ignore', 'utf-8');
    const store = createStore(tempDir);

    try {
      const tracker = await FileChangeTracker.create({
        store,
        runId: 'run-1',
        sessionId: 'session-1',
        roots: [workDir],
        intervalMs: 1000,
        now: () => 1000,
      });

      fs.writeFileSync(path.join(workDir, 'existing.md'), 'one\ntwo\n', 'utf-8');
      fs.writeFileSync(path.join(workDir, 'new.md'), 'created\n', 'utf-8');
      fs.writeFileSync(path.join(workDir, 'large.bin'), Buffer.alloc(1024 * 1024 + 1));
      fs.rmSync(path.join(workDir, '.claude', 'ignored.md'), { force: true });
      let changes = await tracker.poll();

      expect(changes).toEqual(expect.arrayContaining([
        expect.objectContaining({ path: 'existing.md', changeKind: 'modified' }),
        expect.objectContaining({ path: 'new.md', changeKind: 'created', additions: 2 }),
        expect.objectContaining({ path: 'large.bin', changeKind: 'created', isBinary: true }),
      ]));
      expect(changes.some((change) => change.path.includes('.claude'))).toBe(false);

      fs.writeFileSync(path.join(workDir, 'existing.md'), 'one\ntwo\nthree\n', 'utf-8');
      changes = await tracker.poll();
      expect(changes).toEqual(expect.arrayContaining([
        expect.objectContaining({ path: 'existing.md', changeKind: 'modified', additions: 1 }),
      ]));

      fs.rmSync(path.join(workDir, 'existing.md'), { force: true });
      changes = await tracker.poll();
      expect(changes).toEqual(expect.arrayContaining([
        expect.objectContaining({ path: 'existing.md', changeKind: 'deleted' }),
      ]));
      expect(store.listFileChanges('run-1')).toEqual(expect.arrayContaining([
        expect.objectContaining({ path: 'existing.md', changeKind: 'deleted' }),
        expect.objectContaining({ path: 'new.md', changeKind: 'created' }),
      ]));
    } finally {
      store.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
