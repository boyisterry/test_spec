import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import ora from 'ora';

interface ClientOptions {
  projectRoot?: string;
  trustProject?: boolean;
}

const require = createRequire(import.meta.url);

function distRoot(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
}

function electronCliPath(): string | undefined {
  try {
    return require.resolve('electron/cli.js');
  } catch {
    return undefined;
  }
}

function electronPathCandidate(): string | undefined {
  const bin = process.platform === 'win32' ? 'electron.cmd' : 'electron';
  const candidate = path.join(process.cwd(), 'node_modules', '.bin', bin);
  return fs.existsSync(candidate) ? candidate : undefined;
}

function spawnElectron(mainPath: string, args: string[]): Promise<number | null> {
  const cliPath = electronCliPath();
  const localBin = electronPathCandidate();
  const command = cliPath ? process.execPath : localBin ?? 'electron';
  const commandArgs = cliPath ? [cliPath, mainPath, ...args] : [mainPath, ...args];

  return new Promise((resolve, reject) => {
    const child = spawn(command, commandArgs, {
      cwd: process.cwd(),
      stdio: 'inherit',
    });
    child.on('error', reject);
    child.on('exit', (code) => resolve(code));
  });
}

export function registerClientCommand(program: Command): void {
  program
    .command('client')
    .description('Launch the TestSpec visual desktop client')
    .option('--project-root <path>', 'Project root to open; defaults to current directory')
    .option('--trust-project', 'Trust this project for runtime execution')
    .action(async (options: ClientOptions) => {
      try {
        const mainPath = path.join(distRoot(), 'client', 'app', 'main.js');
        if (!fs.existsSync(mainPath)) {
          throw new Error('Desktop client entry is missing. Run `npm run build` first.');
        }
        if (!electronCliPath() && !electronPathCandidate()) {
          throw new Error(
            'Electron is required to launch the visual client. ' +
            'Install dependencies with `npm install`, then run `npm run client` or `testspec client`.'
          );
        }

        const args = ['--project-root', path.resolve(options.projectRoot ?? process.cwd())];
        if (options.trustProject) {
          args.push('--trust-project');
        }
        const code = await spawnElectron(mainPath, args);
        if (code && code !== 0) {
          process.exitCode = code;
        }
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      }
    });
}
