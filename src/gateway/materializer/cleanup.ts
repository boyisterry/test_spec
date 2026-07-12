import * as fs from 'node:fs/promises';
import * as path from 'node:path';

export const DEFAULT_RUNTIME_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface GatewayRuntimeCleanupOptions {
  now?: number;
  ttlMs?: number;
  keepRunIds?: Iterable<string>;
}

type RuntimeDirEntry = {
  name: string;
  isDirectory(): boolean;
};

export async function cleanupGatewayRuntimeDirs(
  dataDir: string,
  options: GatewayRuntimeCleanupOptions = {}
): Promise<number> {
  const runtimeRoot = path.join(dataDir, 'runtime');
  const now = options.now ?? Date.now();
  const ttlMs = options.ttlMs ?? DEFAULT_RUNTIME_TTL_MS;
  const keepRunIds = new Set(options.keepRunIds ?? []);
  let entries: RuntimeDirEntry[];

  try {
    entries = await fs.readdir(runtimeRoot, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return 0;
    }
    throw error;
  }

  let removed = 0;
  for (const entry of entries) {
    if (!entry.isDirectory() || keepRunIds.has(entry.name)) {
      continue;
    }
    const entryPath = path.join(runtimeRoot, entry.name);
    let stat: Awaited<ReturnType<typeof fs.stat>>;
    try {
      stat = await fs.stat(entryPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        continue;
      }
      throw error;
    }
    if (now - stat.mtimeMs <= ttlMs) {
      continue;
    }
    await fs.rm(entryPath, { recursive: true, force: true });
    removed += 1;
  }

  return removed;
}
