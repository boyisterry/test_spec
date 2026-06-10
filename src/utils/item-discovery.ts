import { promises as fs } from 'fs';
import path from 'path';

async function hasChangeMarker(dir: string): Promise<boolean> {
  for (const fileName of ['analysis.md', 'proposal.md', 'tasks.md', '.testspec.yaml']) {
    try {
      await fs.access(path.join(dir, fileName));
      return true;
    } catch {
      // Try the next marker.
    }
  }
  return false;
}

export async function getActiveChangeIds(root: string = process.cwd()): Promise<string[]> {
  const changesPath = path.join(root, 'testspec', 'changes');
  try {
    const entries = await fs.readdir(changesPath, { withFileTypes: true });
    const result: string[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'archive') continue;
      if (await hasChangeMarker(path.join(changesPath, entry.name))) {
        result.push(entry.name);
      }
    }
    return result.sort();
  } catch {
    return [];
  }
}

export async function getSpecIds(root: string = process.cwd()): Promise<string[]> {
  const specsPath = path.join(root, 'testspec', 'specs');
  const result: string[] = [];
  try {
    const entries = await fs.readdir(specsPath, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const specFile = path.join(specsPath, entry.name, 'spec.md');
      try {
        await fs.access(specFile);
        result.push(entry.name);
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
  return result.sort();
}

export async function getArchivedChangeIds(root: string = process.cwd()): Promise<string[]> {
  const archivePath = path.join(root, 'testspec', 'changes', 'archive');
  try {
    const entries = await fs.readdir(archivePath, { withFileTypes: true });
    const result: string[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      if (await hasChangeMarker(path.join(archivePath, entry.name))) {
        result.push(entry.name);
      }
    }
    return result.sort();
  } catch {
    return [];
  }
}
