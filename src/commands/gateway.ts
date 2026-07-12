import { spawn } from 'node:child_process';
import { Command } from 'commander';
import ora from 'ora';

import { assertGatewaySharedDirConfigured, loadGatewayConfig } from '../gateway/config/index.js';
import { updateGatewayConfig } from '../gateway/documents/index.js';
import {
  clearGatewayState,
  isProcessAlive,
  readGatewayState,
} from '../gateway/server/state.js';
import {
  closeGatewayDaemonLogFile,
  createGatewayDaemonLogFile,
} from '../gateway/server/daemon-log.js';
import { assertNodeSqliteAvailable } from '../gateway/store/sqlite-capability.js';
import { ProjectTrustRegistry } from '../gateway/trust/index.js';

interface GatewayStartOptions {
  port?: string;
  daemon?: boolean;
  trustProject?: boolean;
}

type HostCommandName = 'service' | 'gateway';

function parsePort(port: string | undefined): number | undefined {
  if (port === undefined) {
    return undefined;
  }
  const parsed = Number(port);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65535) {
    throw new Error(`Invalid port: ${port}`);
  }
  return parsed;
}

function ensureTrusted(projectRoot: string, dataDir: string, trustProject?: boolean): void {
  const trust = new ProjectTrustRegistry(dataDir);
  if (trustProject) {
    trust.trust(projectRoot);
  }
  if (!trust.isTrusted(projectRoot)) {
    throw new Error(`Project is not trusted for runtime execution: ${projectRoot}. Re-run with --trust-project after reviewing this repository.`);
  }
}

function configureHostCommand(command: Command, commandName: HostCommandName): void {
  const label = commandName === 'gateway' ? 'Gateway' : 'Service';
  const lowerLabel = commandName === 'gateway' ? 'gateway' : 'service';

  command
    .command('start')
    .description(`Start the project-scoped ${lowerLabel} host`)
    .option('--port <port>', `Override configured ${lowerLabel} port`)
    .option('--daemon', 'Start in the background')
    .option('--trust-project', `Trust this project for ${lowerLabel} execution`)
    .action(async (options: GatewayStartOptions) => {
      try {
        const port = parsePort(options.port);
        const config = loadGatewayConfig(process.cwd(), port ? { server: { port } } : {});
        assertGatewaySharedDirConfigured(config);
        await assertNodeSqliteAvailable();
        ensureTrusted(config.projectRoot, config.server.dataDir, options.trustProject);

        const existing = readGatewayState(config.server.dataDir, config.projectRoot);
        if (existing && isProcessAlive(existing.pid)) {
          console.log(`${label} already running at http://${existing.host}:${existing.port}`);
          return;
        }
        if (existing) {
          clearGatewayState(config.server.dataDir, config.projectRoot);
        }

        if (options.daemon) {
          const args = [process.argv[1], commandName, 'start'];
          if (port) {
            args.push('--port', String(port));
          }
          const logFile = createGatewayDaemonLogFile(config.server.dataDir, commandName);
          const child = (() => {
            try {
              return spawn(process.execPath, args, {
                cwd: process.cwd(),
                detached: true,
                stdio: ['ignore', logFile.fd, logFile.fd],
              });
            } finally {
              closeGatewayDaemonLogFile(logFile);
            }
          })();
          child.unref();
          console.log(`${label} daemon starting for ${config.projectRoot}`);
          console.log(`Log: ${logFile.path}`);
          return;
        }

        const { installGatewayShutdownHandlers, startGatewayServer } = await import('../gateway/server/index.js');
        const server = await startGatewayServer(config);
        installGatewayShutdownHandlers(config, server);
        console.log(`${label} running at http://${config.server.host}:${config.server.port}`);
        await new Promise(() => {});
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      }
    });

  command
    .command('config')
    .description(`Configure project-local ${lowerLabel} settings before startup`)
    .command('shared-dir <path>')
    .description('Set the project shared workspace directory required by the runtime')
    .action((sharedDir: string) => {
      try {
        const updated = updateGatewayConfig(process.cwd(), {
          workspace: { sharedDir },
        });
        console.log(`Set gateway.workspace.sharedDir = ${updated.workspace.sharedDir}`);
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      }
    });

  command
    .command('status')
    .description(`Show ${lowerLabel} status for the current project`)
    .action(() => {
      try {
        const config = loadGatewayConfig(process.cwd());
        const state = readGatewayState(config.server.dataDir, config.projectRoot);
        if (!state) {
          console.log(`${label} is not running.`);
          return;
        }
        if (!isProcessAlive(state.pid)) {
          clearGatewayState(config.server.dataDir, config.projectRoot);
          console.log(`${label} is not running. Removed stale state.`);
          return;
        }
        console.log(`${label} running at http://${state.host}:${state.port}`);
        console.log(`PID: ${state.pid}`);
        console.log(`Project: ${state.projectRoot}`);
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      }
    });

  command
    .command('stop')
    .description(`Stop the ${lowerLabel} host for the current project`)
    .action(() => {
      try {
        const config = loadGatewayConfig(process.cwd());
        const state = readGatewayState(config.server.dataDir, config.projectRoot);
        if (!state || !isProcessAlive(state.pid)) {
          clearGatewayState(config.server.dataDir, config.projectRoot);
          console.log(`${label} is not running.`);
          return;
        }
        process.kill(state.pid, 'SIGTERM');
        clearGatewayState(config.server.dataDir, config.projectRoot);
        console.log(`Stopped ${lowerLabel} PID ${state.pid}.`);
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      }
    });

  command
    .command('open')
    .description('Deprecated alias. Use `testspec client` for the visual desktop client')
    .action(() => {
      console.log(`The browser ${lowerLabel} UI entry is deprecated. Use \`testspec client --trust-project\` to launch the visual desktop client.`);
      process.exitCode = 1;
    });
}

export function registerGatewayCommand(program: Command): void {
  const service = program.command('service', { hidden: true }).description('Legacy internal service host commands');
  configureHostCommand(service, 'service');

  const gateway = program.command('gateway', { hidden: true }).description('Compatibility alias for the local TestSpec service host');
  configureHostCommand(gateway, 'gateway');

  program
    .command('ui', { hidden: true })
    .description('Deprecated alias. Use `testspec client` for the visual desktop client')
    .action(() => {
      console.log('The browser UI entry is deprecated. Use `testspec client --trust-project` to launch the visual desktop client.');
      process.exitCode = 1;
    });
}
