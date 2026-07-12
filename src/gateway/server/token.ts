import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

export function getGatewayTokenPath(dataDir: string): string {
  return path.join(dataDir, 'token');
}

export function ensureGatewayToken(dataDir: string): string {
  const tokenPath = getGatewayTokenPath(dataDir);
  fs.mkdirSync(dataDir, { recursive: true });
  if (!fs.existsSync(tokenPath)) {
    fs.writeFileSync(tokenPath, `${crypto.randomBytes(32).toString('hex')}\n`, 'utf-8');
  }
  if (process.platform !== 'win32') {
    try {
      fs.chmodSync(tokenPath, 0o600);
    } catch {
      // Best effort; callers can still use the token on restricted filesystems.
    }
  }
  return fs.readFileSync(tokenPath, 'utf-8').trim();
}

export function readGatewayToken(dataDir: string): string | null {
  try {
    return fs.readFileSync(getGatewayTokenPath(dataDir), 'utf-8').trim();
  } catch {
    return null;
  }
}

export function createGatewayBootstrapToken(dataDir: string, ttlMs = 60_000): string {
  const token = crypto.randomBytes(24).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const bootstrapDir = path.join(dataDir, 'bootstrap');
  const tokenPath = path.join(bootstrapDir, `${tokenHash}.json`);
  fs.mkdirSync(bootstrapDir, { recursive: true });
  fs.writeFileSync(
    tokenPath,
    `${JSON.stringify({
      tokenHash,
      createdAt: Date.now(),
      expiresAt: Date.now() + ttlMs,
    }, null, 2)}\n`,
    'utf-8'
  );
  if (process.platform !== 'win32') {
    try {
      fs.chmodSync(tokenPath, 0o600);
    } catch {
      // Best effort on restricted filesystems.
    }
  }
  return token;
}

export function consumeGatewayBootstrapToken(dataDir: string, token: string): boolean {
  if (!token) {
    return false;
  }
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const tokenPath = path.join(dataDir, 'bootstrap', `${tokenHash}.json`);
  try {
    const parsed = JSON.parse(fs.readFileSync(tokenPath, 'utf-8')) as { expiresAt?: unknown };
    fs.rmSync(tokenPath, { force: true });
    return typeof parsed.expiresAt === 'number' && parsed.expiresAt >= Date.now();
  } catch {
    return false;
  }
}
