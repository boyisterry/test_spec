import * as fs from 'node:fs';
import * as path from 'node:path';

interface TrustRecord {
  projectRoot: string;
  trustedAt: number;
  testspecVersion?: string;
}

interface TrustState {
  version: 1;
  projects: Record<string, TrustRecord>;
}

function emptyState(): TrustState {
  return { version: 1, projects: {} };
}

export class ProjectTrustRegistry {
  readonly registryPath: string;

  constructor(dataDir: string) {
    this.registryPath = path.join(dataDir, 'trusted-projects.json');
  }

  isTrusted(projectRoot: string): boolean {
    const state = this.read();
    return Boolean(state.projects[path.resolve(projectRoot)]);
  }

  trust(projectRoot: string, options: { testspecVersion?: string; trustedAt?: number } = {}): void {
    const resolvedRoot = path.resolve(projectRoot);
    const state = this.read();
    state.projects[resolvedRoot] = {
      projectRoot: resolvedRoot,
      trustedAt: options.trustedAt ?? Date.now(),
      testspecVersion: options.testspecVersion,
    };
    this.write(state);
  }

  untrust(projectRoot: string): void {
    const resolvedRoot = path.resolve(projectRoot);
    const state = this.read();
    delete state.projects[resolvedRoot];
    this.write(state);
  }

  private read(): TrustState {
    try {
      if (!fs.existsSync(this.registryPath)) {
        return emptyState();
      }
      const parsed = JSON.parse(fs.readFileSync(this.registryPath, 'utf-8'));
      if (parsed?.version !== 1 || typeof parsed.projects !== 'object' || parsed.projects === null) {
        console.warn(`Ignoring unsupported TestSpec trust registry format at ${this.registryPath}`);
        return emptyState();
      }
      return parsed as TrustState;
    } catch {
      return emptyState();
    }
  }

  private write(state: TrustState): void {
    fs.mkdirSync(path.dirname(this.registryPath), { recursive: true });
    fs.writeFileSync(this.registryPath, `${JSON.stringify(state, null, 2)}\n`, 'utf-8');
  }
}
