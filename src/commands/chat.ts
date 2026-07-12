import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { Command } from 'commander';
import ora from 'ora';

import { renderCliRuntimeEvent } from '../client/cli/index.js';
import { isFinalRuntimeEvent } from '../client/core/event-types.js';
import type { RuntimeClient } from '../client/core/runtime-client.js';
import { loadGatewayConfig } from '../gateway/config/index.js';
import type { RuntimeEvent } from '../gateway/service/index.js';
import type { GatewayAgentEventRecord, GatewayMessageRecord, GatewayRunRecord } from '../gateway/store/types.js';

interface ChatOptions {
  sessionId?: string;
  agent?: string;
  json?: boolean;
  trustProject?: boolean;
}

interface ChatState {
  sessionId?: string;
  activeRunId?: string;
  activeRunPromise?: Promise<RuntimeEvent>;
}

function formatDate(value: number | undefined): string {
  return value ? new Date(value).toISOString() : '-';
}

function snippet(value: string | undefined, maxLength = 100): string {
  if (!value) {
    return '';
  }
  const normalized = value.replace(/\s+/g, ' ').trim();
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength - 1)}...` : normalized;
}

function printFinalEvent(event: RuntimeEvent, options: ChatOptions, state: ChatState): void {
  if (options.json) {
    return;
  }
  process.stdout.write('\n');
  if (event.error) {
    console.log(`Error: ${event.error}`);
  }
  console.log(`Run ${event.status ?? 'failed'}: ${event.runId}`);
  console.log(`Session: ${event.sessionId ?? state.sessionId}`);
}

function printMessages(messages: GatewayMessageRecord[]): void {
  console.log('Messages:');
  if (messages.length === 0) {
    console.log('  (none)');
    return;
  }
  for (const message of messages) {
    console.log(`  [${message.role}] ${message.content}`);
  }
}

function printRuns(runs: GatewayRunRecord[]): void {
  console.log('Runs:');
  if (runs.length === 0) {
    console.log('  (none)');
    return;
  }
  for (const run of runs) {
    const finished = run.finishedAt ? `, finished ${formatDate(run.finishedAt)}` : '';
    console.log(`  ${run.id}: ${run.status}, agent ${run.agent}${finished}`);
    if (run.error) {
      console.log(`    Error: ${run.error}`);
    }
  }
}

function printAgentEvents(events: GatewayAgentEventRecord[]): void {
  console.log('Agent Events:');
  if (events.length === 0) {
    console.log('  (none)');
    return;
  }
  for (const event of events) {
    const parent = event.parentAgentName ? ` <- ${event.parentAgentName}` : '';
    const content = event.content ? `: ${snippet(event.content)}` : '';
    console.log(`  [${event.agentName}${parent}] ${event.eventKind}${content}`);
  }
}

function printRecords(client: RuntimeClient, state: ChatState, options: ChatOptions): void {
  if (!state.sessionId) {
    console.log('No active session.');
    return;
  }

  const session = client.getSession(state.sessionId);
  const messages = client.getSessionMessages(state.sessionId);
  const runs = client.listRuns(state.sessionId);
  const agentEvents = client.listSessionAgentEvents(state.sessionId);

  if (options.json) {
    console.log(JSON.stringify({ session, messages, runs, agentEvents }, null, 2));
    return;
  }

  if (!session) {
    console.log(`Session record is not available yet: ${state.sessionId}`);
    return;
  }

  console.log(`Session: ${session.id}`);
  console.log(`Status: ${session.status}`);
  console.log(`Agent: ${session.agent}`);
  console.log(`Updated: ${formatDate(session.updatedAt)}`);
  console.log();
  printMessages(messages);
  console.log();
  printRuns(runs);
  console.log();
  printAgentEvents(agentEvents);
}

function printAgents(client: RuntimeClient, state: ChatState, options: ChatOptions): void {
  if (!state.sessionId) {
    console.log('No active session.');
    return;
  }

  const events = state.activeRunId
    ? client.listRunEvents(state.activeRunId)
    : client.listSessionAgentEvents(state.sessionId);

  if (options.json) {
    console.log(JSON.stringify(events, null, 2));
    return;
  }

  printAgentEvents(events);
}

async function waitForActiveRun(state: ChatState): Promise<void> {
  if (state.activeRunPromise) {
    await state.activeRunPromise;
  }
}

async function cancelActiveRun(client: RuntimeClient, state: ChatState): Promise<void> {
  if (!state.activeRunId) {
    console.log('No active run.');
    return;
  }

  const activeRun = state.activeRunPromise;
  await client.cancelRun(state.activeRunId);
  if (activeRun) {
    await activeRun;
  }
}

function startChatTurn(
  client: RuntimeClient,
  prompt: string,
  options: ChatOptions,
  state: ChatState
): void {
  let runId = '';
  let unsubscribe = (): void => {};
  const finalEventPromise = new Promise<RuntimeEvent>((resolve) => {
    unsubscribe = client.onEvent((event) => {
      if (runId && event.runId !== runId) {
        return;
      }
      renderCliRuntimeEvent(event, { json: options.json });
      if (isFinalRuntimeEvent(event)) {
        unsubscribe();
        if (state.activeRunId === event.runId) {
          state.activeRunId = undefined;
          state.activeRunPromise = undefined;
        }
        printFinalEvent(event, options, state);
        resolve(event);
      }
    });
  });

  let handle;
  try {
    handle = client.sendMessage({
      prompt,
      sessionId: state.sessionId,
      agent: options.agent,
      trustProject: options.trustProject,
    });
  } catch (error) {
    unsubscribe();
    throw error;
  }
  runId = handle.runId;
  state.activeRunId = handle.runId;
  state.sessionId = handle.sessionId;
  state.activeRunPromise = finalEventPromise;
}

export function registerChatCommand(program: Command): void {
  program
    .command('chat')
    .description('Open an interactive TestSpec runtime session')
    .option('--session-id <uuid>', 'Claude/TestSpec session id to resume')
    .option('--agent <agent>', 'Override configured master agent')
    .option('--json', 'Print normalized stream events as JSON lines')
    .option('--trust-project', 'Trust this project for runtime execution')
    .action(async (options: ChatOptions) => {
      let client: RuntimeClient | undefined;
      const state: ChatState = {
        sessionId: options.sessionId,
      };
      const readline = createInterface({ input, output });
      let readlineClosed = false;
      readline.on('close', () => {
        readlineClosed = true;
      });
      const promptForNextLine = (): void => {
        if (!readlineClosed) {
          readline.prompt();
        }
      };

      try {
        const config = loadGatewayConfig(process.cwd());
        const { InProcessRuntimeClient } = await import('../client/core/runtime-client.js');
        client = new InProcessRuntimeClient(config);
        console.log('TestSpec chat. Controls: /agents /records /config /cancel /new /exit');
        if (state.sessionId) {
          console.log(`Session: ${state.sessionId}`);
        }

        readline.setPrompt('testspec> ');
        promptForNextLine();
        for await (const line of readline) {
          const prompt = line.trim();
          if (!prompt) {
            promptForNextLine();
            continue;
          }
          if (prompt === '/exit' || prompt === '/quit') {
            if (state.activeRunId) {
              await cancelActiveRun(client, state);
            }
            break;
          }
          if (prompt === '/cancel') {
            await cancelActiveRun(client, state);
            promptForNextLine();
            continue;
          }
          if (prompt === '/agents') {
            printAgents(client, state, options);
            promptForNextLine();
            continue;
          }
          if (prompt === '/records') {
            printRecords(client, state, options);
            promptForNextLine();
            continue;
          }
          if (prompt === '/config') {
            console.log(JSON.stringify(client.getEffectiveConfig(), null, 2));
            promptForNextLine();
            continue;
          }
          if (prompt === '/new') {
            if (state.activeRunId) {
              console.log('Cannot start a new session while a run is active. Use /cancel first.');
              promptForNextLine();
              continue;
            }
            state.sessionId = undefined;
            console.log('Started a new session.');
            promptForNextLine();
            continue;
          }

          if (state.activeRunId) {
            console.log('A run is already active. Use /cancel or wait for it to finish.');
            promptForNextLine();
            continue;
          }

          startChatTurn(client, prompt, options, state);
          promptForNextLine();
        }
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      } finally {
        if (client && state.activeRunId) {
          await client.cancelRun(state.activeRunId).catch(() => undefined);
          await waitForActiveRun(state).catch(() => undefined);
        }
        if (!readlineClosed) {
          readline.close();
        }
        client?.close();
      }
    });
}
