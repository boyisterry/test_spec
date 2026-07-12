import * as fs from 'node:fs/promises';
import * as path from 'node:path';

export interface GatewayRunFilePaths {
  runRoot: string;
  metadataPath: string;
  eventsPath: string;
  stderrPath: string;
  patchPath: string;
}

export async function createRunFilePaths(runDir: string, runId: string): Promise<GatewayRunFilePaths> {
  const runRoot = path.join(runDir, runId);
  await fs.mkdir(runRoot, { recursive: true });
  return {
    runRoot,
    metadataPath: path.join(runRoot, 'metadata.json'),
    eventsPath: path.join(runRoot, 'events.ndjson'),
    stderrPath: path.join(runRoot, 'stderr.log'),
    patchPath: path.join(runRoot, 'workspace_diff.patch'),
  };
}

export async function writeRunMetadata(
  paths: GatewayRunFilePaths,
  metadata: Record<string, unknown>
): Promise<void> {
  await fs.writeFile(paths.metadataPath, `${JSON.stringify(metadata, null, 2)}\n`, 'utf-8');
}

export async function appendRunEvent(paths: GatewayRunFilePaths, event: unknown): Promise<void> {
  await fs.appendFile(paths.eventsPath, `${JSON.stringify(event)}\n`, 'utf-8');
}

export async function appendRunStderr(paths: GatewayRunFilePaths, chunk: string): Promise<void> {
  await fs.appendFile(paths.stderrPath, chunk, 'utf-8');
}
