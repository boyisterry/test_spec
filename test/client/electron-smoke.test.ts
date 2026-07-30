import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);

function makeProject(): string {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-electron-client-'));
  fs.mkdirSync(path.join(projectRoot, 'testspec'), { recursive: true });
  fs.writeFileSync(path.join(projectRoot, 'testspec', 'config.yaml'), [
    'schema: testspec',
    'gateway:',
    '  server:',
    '    dataDir: .testspec/data',
    '',
  ].join('\n'));
  return projectRoot;
}

function runElectronSmoke(projectRoot: string, resultPath: string, screenshotPath: string): Promise<{
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}> {
  const electronPath = require('electron') as string;
  const mainPath = path.join(process.cwd(), 'dist', 'client', 'app', 'main.js');
  return new Promise((resolve, reject) => {
    const child = spawn(electronPath, [
      mainPath,
      '--project-root',
      projectRoot,
      '--trust-project',
    ], {
      env: {
        ...process.env,
        TESTSPEC_CLIENT_SMOKE: '1',
        TESTSPEC_CLIENT_SMOKE_FILE: resultPath,
        TESTSPEC_CLIENT_SMOKE_SCREENSHOT: screenshotPath,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const chunks = { stdout: '', stderr: '' };
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Electron smoke test timed out'));
    }, 15_000);
    child.stdout.on('data', (chunk) => {
      chunks.stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      chunks.stderr += String(chunk);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('exit', (exitCode, signal) => {
      clearTimeout(timer);
      resolve({
        exitCode,
        signal,
        stdout: chunks.stdout,
        stderr: chunks.stderr,
      });
    });
  });
}

describe.skipIf(process.env.TESTSPEC_RUN_ELECTRON_SMOKE !== '1')('Electron desktop client smoke', () => {
  it('starts the real client window, renders the project shell, and exposes only client actions', async () => {
    const projectRoot = makeProject();
    const resultPath = path.join(os.tmpdir(), `testspec-electron-smoke-${Date.now()}.json`);
    const screenshotPath = path.join(os.tmpdir(), `testspec-electron-smoke-${Date.now()}.png`);
    try {
      const result = await runElectronSmoke(projectRoot, resultPath, screenshotPath);
      expect(result, `${result.stderr}\n${result.stdout}`).toEqual(expect.objectContaining({
        exitCode: 0,
        signal: null,
      }));
      const smoke = JSON.parse(fs.readFileSync(resultPath, 'utf-8')) as {
        title: string;
        activePanel: string;
        disabledActionCount: number;
        projectRowCount: number;
        hasProjectList: boolean;
        hasSettingsButton: boolean;
        hasRunInspectorButton: boolean;
        hasGoalModeButton: boolean;
        hasGoalDrawer: boolean;
        runInspectorOpen: boolean;
        inspectorCardCount: number;
        inspectorCardToggleCount: number;
        hasBridge: boolean;
        hasClientTitle: boolean;
        hasSetupCopy: boolean;
        timedOut: boolean;
      };
      expect(smoke).toEqual(expect.objectContaining({
        title: 'TestSpec 客户端',
        hasBridge: true,
        hasClientTitle: true,
        hasProjectList: true,
        hasSettingsButton: true,
        hasRunInspectorButton: true,
        hasGoalModeButton: true,
        hasGoalDrawer: true,
        runInspectorOpen: false,
        timedOut: false,
      }));
      expect(['setup', 'chat']).toContain(smoke.activePanel);
      if (smoke.activePanel === 'setup') {
        expect(smoke.hasSetupCopy).toBe(true);
      }
      expect(smoke.inspectorCardCount).toBeGreaterThanOrEqual(4);
      expect(smoke.inspectorCardToggleCount).toBe(smoke.inspectorCardCount);
      expect(fs.statSync(screenshotPath).size).toBeGreaterThan(1000);
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
      fs.rmSync(resultPath, { force: true });
      fs.rmSync(screenshotPath, { force: true });
    }
  }, 45_000);
});
