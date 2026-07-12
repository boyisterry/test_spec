import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

export class GatewaySessionConflictError extends Error {
  constructor(sessionId: string) {
    super(`A run is already active for session ${sessionId}`);
    this.name = 'GatewaySessionConflictError';
  }
}

export interface GatewaySessionLock {
  readonly sessionId: string;
  readonly lockPath: string;
  release(): void;
}

interface LockOwner {
  pid: number;
  sessionId: string;
  createdAt: number;
}

function sessionLockPath(dataDir: string, sessionId: string): string {
  const digest = crypto.createHash('sha256').update(sessionId).digest('hex');
  return path.join(dataDir, 'locks', 'sessions', `${digest}.lock`);
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readOwner(lockPath: string): LockOwner | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(lockPath, 'owner.json'), 'utf-8'));
    return typeof parsed?.pid === 'number' ? parsed as LockOwner : null;
  } catch {
    return null;
  }
}

function removeIfStale(lockPath: string): boolean {
  const owner = readOwner(lockPath);
  if (!owner || isPidAlive(owner.pid)) {
    return false;
  }
  fs.rmSync(lockPath, { recursive: true, force: true });
  return true;
}

export function acquireGatewaySessionLock(dataDir: string, sessionId: string): GatewaySessionLock {
  const lockPath = sessionLockPath(dataDir, sessionId);
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      fs.mkdirSync(lockPath);
      const owner: LockOwner = {
        pid: process.pid,
        sessionId,
        createdAt: Date.now(),
      };
      fs.writeFileSync(path.join(lockPath, 'owner.json'), `${JSON.stringify(owner, null, 2)}\n`, 'utf-8');
      return {
        sessionId,
        lockPath,
        release() {
          fs.rmSync(lockPath, { recursive: true, force: true });
        },
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || !removeIfStale(lockPath)) {
        throw new GatewaySessionConflictError(sessionId);
      }
    }
  }

  throw new GatewaySessionConflictError(sessionId);
}
