import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const fixtureRoot = path.dirname(fileURLToPath(import.meta.url));
const fakeClaudeFixture = path.resolve(fixtureRoot, '..', 'fixtures', 'fake-claude.mjs');

export interface FakeClaudeOptions {
  lines?: unknown[];
  stderr?: string;
  exitCode?: number;
  startDelayMs?: number;
  lineDelayMs?: number;
  endDelayMs?: number;
  malformed?: string;
  startedFile?: string;
  neverExit?: boolean;
  fileWrites?: Array<{
    path: string;
    content?: string;
    delayMs?: number;
    append?: boolean;
    delete?: boolean;
  }>;
}

export function installFakeClaude(targetDir: string): string {
  const executable = path.join(targetDir, 'fake-claude.mjs');
  fs.copyFileSync(fakeClaudeFixture, executable);
  fs.chmodSync(executable, 0o755);
  return executable;
}

export function fakeClaudeEnv(options: FakeClaudeOptions = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  if (options.lines !== undefined) {
    env.FAKE_CLAUDE_LINES = JSON.stringify(options.lines);
  }
  if (options.stderr !== undefined) {
    env.FAKE_CLAUDE_STDERR = options.stderr;
  }
  if (options.exitCode !== undefined) {
    env.FAKE_CLAUDE_EXIT_CODE = String(options.exitCode);
  }
  if (options.startDelayMs !== undefined) {
    env.FAKE_CLAUDE_START_DELAY_MS = String(options.startDelayMs);
  }
  if (options.lineDelayMs !== undefined) {
    env.FAKE_CLAUDE_LINE_DELAY_MS = String(options.lineDelayMs);
  }
  if (options.endDelayMs !== undefined) {
    env.FAKE_CLAUDE_END_DELAY_MS = String(options.endDelayMs);
  }
  if (options.malformed !== undefined) {
    env.FAKE_CLAUDE_MALFORMED = options.malformed;
  }
  if (options.startedFile !== undefined) {
    env.FAKE_CLAUDE_STARTED_FILE = options.startedFile;
  }
  if (options.neverExit) {
    env.FAKE_CLAUDE_NEVER_EXIT = '1';
  }
  if (options.fileWrites) {
    env.FAKE_CLAUDE_FILE_WRITES = JSON.stringify(options.fileWrites);
  }
  return env;
}

export function createGatewayProject(options: {
  prefix?: string;
  fakeClaudePath?: string;
  port?: number;
  dataDir?: string;
  host?: string;
} = {}): { projectRoot: string; fakeClaude: string } {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), options.prefix ?? 'testspec-gateway-project-'));
  const fakeClaude = options.fakeClaudePath ?? installFakeClaude(projectRoot);
  fs.mkdirSync(path.join(projectRoot, 'testspec'), { recursive: true });
  fs.writeFileSync(
    path.join(projectRoot, 'testspec', 'config.yaml'),
    `schema: testspec
gateway:
  server:
    host: ${options.host ?? '127.0.0.1'}
    port: ${options.port ?? 18789}
    dataDir: ${options.dataDir ?? '.testspec/data'}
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
    spec-reviewer:
      description: Reviewer
      prompt: Reviewer prompt
`
  );
  return { projectRoot, fakeClaude };
}

export async function waitForFile(filePath: string, timeoutMs = 3000): Promise<void> {
  const startedAt = Date.now();
  while (!fs.existsSync(filePath)) {
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error(`Timed out waiting for ${filePath}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
