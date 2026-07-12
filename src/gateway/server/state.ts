import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

export interface GatewayProcessState {
  pid: number;
  port: number;
  host: string;
  projectRoot: string;
  startedAt: number;
}

function projectStateKey(projectRoot: string): string {
  return crypto.createHash('sha256').update(path.resolve(projectRoot)).digest('hex').slice(0, 16);
}

export function getGatewayStatePath(dataDir: string, projectRoot: string): string {
  return path.join(dataDir, 'state', `${projectStateKey(projectRoot)}.json`);
}

export function readGatewayState(dataDir: string, projectRoot: string): GatewayProcessState | null {
  try {
    const statePath = getGatewayStatePath(dataDir, projectRoot);
    if (!fs.existsSync(statePath)) {
      return null;
    }
    const state = JSON.parse(fs.readFileSync(statePath, 'utf-8')) as GatewayProcessState;
    return path.resolve(state.projectRoot) === path.resolve(projectRoot) ? state : null;
  } catch {
    return null;
  }
}

export function writeGatewayState(dataDir: string, state: GatewayProcessState): void {
  const statePath = getGatewayStatePath(dataDir, state.projectRoot);
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`, 'utf-8');
}

export function clearGatewayState(dataDir: string, projectRoot: string): void {
  fs.rmSync(getGatewayStatePath(dataDir, projectRoot), { force: true });
}

export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
