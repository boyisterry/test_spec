import { Command } from 'commander';
import ora from 'ora';

import { renderCliRuntimeEvent } from '../client/cli/index.js';
import { isFinalRuntimeEvent } from '../client/core/event-types.js';
import { loadGatewayConfig } from '../gateway/config/index.js';
import type { RuntimeEvent } from '../gateway/service/index.js';
import type { InProcessRuntimeClient } from '../client/core/runtime-client.js';

interface RunOptions {
  prompt?: string;
  sessionId?: string;
  agent?: string;
  json?: boolean;
  trustProject?: boolean;
}

function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    let content = '';
    process.stdin.setEncoding('utf-8');
    process.stdin.on('data', (chunk) => {
      content += chunk;
    });
    process.stdin.on('end', () => resolve(content));
    process.stdin.on('error', reject);
  });
}

async function resolvePrompt(promptArg: string | undefined, options: RunOptions): Promise<string> {
  if (options.prompt !== undefined) {
    return options.prompt;
  }
  if (promptArg === '-') {
    return readStdin();
  }
  if (promptArg !== undefined) {
    return promptArg;
  }
  if (!process.stdin.isTTY) {
    return readStdin();
  }
  throw new Error('Prompt is required. Use `testspec run "prompt"`, `testspec run --prompt "..."`, or `testspec run -`.');
}

export function registerRunCommand(program: Command): void {
  program
    .command('run [prompt]')
    .description('Run the configured TestSpec master agent through Claude Code')
    .option('--prompt <text>', 'Prompt text')
    .option('--session-id <uuid>', 'Claude/TestSpec session id to resume')
    .option('--agent <agent>', 'Override configured master agent for this run')
    .option('--json', 'Print normalized stream events as JSON lines')
    .option('--trust-project', 'Trust this project for runtime execution')
    .action(async (promptArg: string | undefined, options: RunOptions) => {
      let client: InProcessRuntimeClient | undefined;
      try {
        const prompt = await resolvePrompt(promptArg, options);
        const config = loadGatewayConfig(process.cwd());
        const { InProcessRuntimeClient } = await import('../client/core/runtime-client.js');
        client = new InProcessRuntimeClient(config);
        let runId = '';
        const finalEventPromise = new Promise<RuntimeEvent>((resolve) => {
          const unsubscribe = client?.onEvent((event) => {
            if (runId && event.runId !== runId) {
              return;
            }
            renderCliRuntimeEvent(event, { json: options.json });
            if (isFinalRuntimeEvent(event)) {
              unsubscribe?.();
              resolve(event);
            }
          });
        });
        const handle = client.sendMessage({
          prompt,
          sessionId: options.sessionId,
          agent: options.agent,
          trustProject: options.trustProject,
        });
        runId = handle.runId;
        const finalEvent = await finalEventPromise;
        const status = finalEvent.status ?? 'failed';

        if (!options.json) {
          process.stdout.write('\n');
          if (finalEvent.error) {
            console.log(`Error: ${finalEvent.error}`);
          }
          console.log(`Run ${status}: ${handle.runId}`);
          console.log(`Session: ${handle.sessionId}`);
        }
        if (status !== 'completed') {
          process.exitCode = 1;
        }
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      } finally {
        client?.close();
      }
    });
}
